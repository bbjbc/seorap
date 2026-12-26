// 문서 화면 기능 점검. 클립보드를 쓰지 않아서 개발 PC 에서 따로 돌려도 안전하다.
// SEORAP_SHOT_DIR 를 주면 화면도 같이 캡처한다.
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { dialog, shell } from 'electron';
import type { DebugContext } from '../src/main/main';

const ICON = path.join(__dirname, '..', '..', 'assets', 'icon.png');

export default async function run({
  app,
  win,
  store,
}: DebugContext): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seorap-md-'));
  const js = (code: string): Promise<unknown> =>
    win.webContents.executeJavaScript(code, true);
  const waitFor = async (label: string, cond: () => unknown): Promise<void> => {
    const deadline = Date.now() + 15_000;
    for (;;) {
      if (await cond()) return;
      if (Date.now() > deadline) throw new Error(`timed out: ${label}`);
      await new Promise((r) => setTimeout(r, 30));
    }
  };
  const shotDir = process.env['SEORAP_SHOT_DIR'];
  const shot = async (name: string): Promise<void> => {
    if (!shotDir) return;
    await new Promise((r) => setTimeout(r, 300));
    fs.mkdirSync(shotDir, { recursive: true });
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(shotDir, `${name}.png`), img.toPNG());
  };
  const failures: string[] = [];
  const check = async (
    name: string,
    fn: () => Promise<void>,
  ): Promise<void> => {
    try {
      await fn();
      console.log('[test] PASS', name);
    } catch (err) {
      failures.push(name);
      await shot(`fail-${failures.length}`);
      console.log('[test] FAIL', name, '-', err);
    }
  };
  const write = (name: string, text: string | Buffer): string => {
    const file = path.join(dir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    return file;
  };
  const text = (sel: string): Promise<unknown> =>
    js(`document.querySelector(${JSON.stringify(sel)})?.textContent ?? null`);
  const click = (sel: string): Promise<unknown> =>
    js(`document.querySelector(${JSON.stringify(sel)}).click()`);
  const hidden = (sel: string): Promise<unknown> =>
    js(`document.querySelector(${JSON.stringify(sel)})?.offsetParent == null`);
  const title = (name: string): Promise<void> =>
    waitFor(name, async () => (await text('#docTitle')) === name);
  /** 문서를 열고 다 그려질 때까지 기다린다. */
  const open = async (file: string): Promise<void> => {
    await js(`scrap.docs.open(${JSON.stringify(file)})`);
    await title(path.basename(file));
    await new Promise((r) => setTimeout(r, 50));
  };
  /** 왼쪽 목록에 보이는 글자를 위에서부터. 폴더는 끝에 / 를 붙인다. */
  const names = (): Promise<unknown> =>
    js(
      `[...document.querySelectorAll('.doc-item')].map((b) => b.querySelector('span').textContent + (b.matches('.doc-fold') ? '/' : '')).join('|')`,
    );
  const row = (name: string): string =>
    `[...document.querySelectorAll('.doc-item')].find((b) => b.querySelector('span').textContent === ${JSON.stringify(name)})`;
  const add = (...paths: string[]): Promise<unknown> =>
    js(`scrap.docs.add(${JSON.stringify(paths)})`);

  /** 탐색기에서 더블클릭한 것처럼 두 번째 서랍을 띄운다. */
  const launch = (file: string): void => {
    const env = { ...process.env };
    delete env['SEORAP_DEBUG_SCRIPT'];
    spawn(process.execPath, [app.getAppPath(), file], { env, stdio: 'ignore' });
  };

  let hits = 0;
  const server = http.createServer((_q, res) => {
    hits++;
    res.setHeader('content-type', 'image/png');
    res.end(fs.readFileSync(ICON));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const remote = `http://127.0.0.1:${(server.address() as AddressInfo).port}/a.png`;

  await waitFor('boot', () => js('!!window.__seorap?.booted()'));
  await js(`scrap.setSettings({ language: 'ko' })`);
  win.setContentSize(1120, 740);
  write('assets/그림 1.png', fs.readFileSync(ICON));

  await check('the docs menu starts with a way to open files', async () => {
    await click('.rail-btn[data-mode="docs"]');
    await waitFor('empty', () =>
      js(`!!document.querySelector('.doc-empty .btn')`),
    );
    await shot('docs-empty');
  });

  await check(
    'a document renders with tables, tasks, code, images',
    async () => {
      write('docs/2. 설치.md', '# 설치');
      write('docs/10. 문제 해결.md', '# 문제 해결');
      await open(
        write(
          'docs/1. 배포 안내.md',
          [
            '---\ntitle: 배포 안내\n---',
            '# 배포 안내\n\n서버를 **한 대씩** 올립니다. 자세한 건 [확인하는 법](#확인하는-법)과 [다음 문서](./next.md)를 봅니다.',
            '- [x] 백업\n- [ ] 마이그레이션\n- [ ] 공지\n  - 슬랙\n  - 메일',
            '| 환경 | 주소 | 대수 |\n|---|:-:|--:|\n| 운영 | `app.example.com` | 4 |\n| 개발 | `dev.example.com` | 1 |',
            '```ts\nexport async function deploy(host: string): Promise<void> {\n  // 한 대씩\n  await run(`ssh app-1 restart`);\n}\n```',
            '> 금요일 오후에는 올리지 않습니다.',
            '<img src="../assets/%EA%B7%B8%EB%A6%BC%201.png" width="72" alt="아이콘">',
            `## 확인하는 법\n\n1. 상태 페이지를 봅니다\n2. 로그를 봅니다\n\n${'긴 글\n\n'.repeat(40)}`,
          ].join('\n\n'),
        ),
      );
      assert.equal(await text('#docBody h1'), '배포 안내');
      assert.equal(
        await js(`document.querySelectorAll('.doc-task').length`),
        3,
      );
      assert.equal(
        await js(`document.querySelectorAll('#docBody td').length`),
        6,
      );
      assert.ok(await js(`!!document.querySelector('#docBody .hljs-keyword')`));
      await waitFor('local image', () =>
        js(`document.querySelector('#docBody img').naturalWidth > 0`),
      );
      await shot('docs');
    },
  );

  await check('the list keeps its order while switching', async () => {
    await add(write('따로/메모.md', '# 메모'));
    await add(path.join(dir, 'docs'));
    // 파일로 넣었던 "1. 배포 안내"는 폴더 쪽에만 남는다. 폴더를 넣으면 첫 문서가 열린다.
    const order = '메모|docs/|1. 배포 안내|2. 설치|10. 문제 해결';
    await waitFor('order', async () => (await names()) === order);
    await title('1. 배포 안내.md');
    await js(`document.querySelector('#docScroll').scrollTop = 300`);
    for (const n of ['2. 설치', '메모', '10. 문제 해결', '2. 설치']) {
      await js(`${row(n)}.click()`);
      await title(`${n}.md`);
      assert.equal(await text('.doc-item[aria-current] span'), n);
      assert.equal(await names(), order, `order after ${n}`);
      assert.equal(await text('#viewDocs .side .pane-title'), '마크다운');
    }
    assert.equal(await js(`document.querySelector('#docScroll').scrollTop`), 0);
    write('docs/3. 새 글.md', '# 새');
    await waitFor('listed', async () =>
      String(await names()).includes('3. 새 글'),
    );
    await shot('docs-list');
  });

  await check(
    'folders fold, and unfold when their document opens',
    async () => {
      await click('.doc-fold');
      await waitFor('folded', async () => (await names()) === '메모|docs/');
      await open(path.join(dir, 'docs', '2. 설치.md'));
      await waitFor('unfolded', async () =>
        String(await names()).includes('2. 설치'),
      );
    },
  );

  await check('removing only touches the list', async () => {
    const x = (name: string): Promise<unknown> =>
      js(`${row(name)}.parentElement.querySelector('.doc-x').click()`);
    // 보고 있지 않은 것을 빼면 보던 문서는 그대로다.
    await x('메모');
    await waitFor(
      'removed',
      async () => !String(await names()).includes('메모'),
    );
    assert.equal(await text('#docTitle'), '2. 설치.md');
    assert.ok(fs.existsSync(path.join(dir, '따로', '메모.md')));
    // 보고 있던 폴더를 빼면 문서도 닫힌다.
    await x('docs');
    await waitFor('emptied', () =>
      js(`!!document.querySelector('.doc-empty')`),
    );
    assert.equal(await names(), '');
    assert.ok(fs.existsSync(path.join(dir, 'docs', '2. 설치.md')));
  });

  await check('the buttons open a file or a folder from Explorer', async () => {
    const real = dialog.showOpenDialog.bind(dialog);
    const answer = (picked: string): void => {
      dialog.showOpenDialog = () =>
        Promise.resolve({ canceled: false, filePaths: [picked] });
    };
    answer(path.join(dir, 'docs', '2. 설치.md'));
    await click('#btnDocOpen');
    await title('2. 설치.md');
    write('폴더/a.md', '# a');
    write('폴더/README.md', '# 읽어 주세요');
    answer(path.join(dir, '폴더'));
    await click('#btnDocFolder');
    await title('README.md');
    assert.equal(await names(), '2. 설치|폴더/|a|README');
    dialog.showOpenDialog = real;
    await open(path.join(dir, 'docs', '1. 배포 안내.md'));
  });

  await check('links scroll, open other documents, or explain', async () => {
    await click('#docBody a[href^="#"]');
    await waitFor('scrolled', () =>
      js(`document.querySelector('#docScroll').scrollTop > 0`),
    );
    await click('#docBody a[href="./next.md"]');
    await waitFor('missing link', async () =>
      String(await js('document.body.innerText')).includes(
        '링크가 가리키는 파일이 없어요',
      ),
    );
    write('docs/next.md', '# 다음');
    await click('#docBody a[href="./next.md"]');
    await title('next.md');
  });

  await check('saving elsewhere refreshes and keeps the position', async () => {
    await add(path.dirname(write('live/live.md', '# 처음')));
    const body = Array.from({ length: 80 }, (_, i) => `문단 ${i}`).join('\n\n');
    const file = write('live/live.md', `# 하나\n\n${body}`);
    await open(file);
    await js(`document.querySelector('#docScroll').scrollTop = 500`);
    // 목록만 바뀌면 글을 다시 그리지 않는다.
    await js(`window.kept = document.querySelector('#docBody h1')`);
    write('live/other.md', '# 다른');
    await waitFor('listed', async () =>
      String(await names()).includes('live|other'),
    );
    assert.ok(
      await js(`window.kept === document.querySelector('#docBody h1')`),
    );
    fs.writeFileSync(file, `# 둘\n\n${body}`);
    await waitFor(
      'rewritten',
      async () => (await text('#docBody h1')) === '둘',
    );
    assert.equal(
      await js(`document.querySelector('#docScroll').scrollTop`),
      500,
    );
    fs.renameSync(write('live/live.tmp', `# 셋\n\n${body}`), file); // 바꿔치기하는 편집기
    await waitFor('replaced', async () => (await text('#docBody h1')) === '셋');
    // 다른 화면에 다녀와도 읽던 자리에 있다.
    await js(`__seorap.setMode('board')`);
    await js(`__seorap.setMode('docs')`);
    assert.equal(
      await js(`document.querySelector('#docScroll').scrollTop`),
      500,
    );
    fs.rmSync(file); // 지워져도 보던 글은 남는다
    await waitFor('unlisted', async () =>
      String(await names()).includes('live/|other'),
    );
    assert.equal(await text('#docBody h1'), '셋');
  });

  await check('two folders of the same name can be told apart', async () => {
    await add(path.dirname(write('다른 프로젝트/live/x.md', '# x')));
    await waitFor('hint', async () =>
      String(
        await js(`document.querySelector('.doc-fold small').textContent`),
      ).includes('다른 프로젝트'),
    );
    await shot('docs-many');
  });

  await check('scripts, styles and hidden requests are stripped', async () => {
    hits = 0;
    await open(
      write(
        'evil/evil.md',
        [
          '# 제목',
          '<script>window.pwned = 1</script>',
          '<img src="x.png" onerror="window.pwned = 1">',
          '<a href="javascript:window.pwned=1">js</a>',
          `<div style="background:url(${remote})" class="rail" id="app">div</div>`,
          `<img srcset="${remote} 2x"><video poster="${remote}" src="${remote}"></video>`,
          `<input type="image" src="${remote}"><link rel="stylesheet" href="${remote}">`,
          '<iframe src="https://example.com"></iframe>',
        ].join('\n\n'),
      ),
    );
    await new Promise((r) => setTimeout(r, 400));
    assert.equal(await js('typeof window.pwned'), 'undefined');
    assert.equal(
      await js(
        `document.querySelectorAll('#docBody :is(script,style,iframe,video,link,[style],[srcset],[onerror],.rail,#app,input)').length`,
      ),
      0,
    );
    // 화면에서 직접 청해도, 메인을 거쳐 청해도 허락하기 전에는 나가지 않는다.
    const ask = (src: string): Promise<unknown> =>
      js(
        `new Promise((r) => { const i = new Image(); i.onload = () => r(true); i.onerror = () => r(false); i.src = ${JSON.stringify(src)}; })`,
      );
    assert.equal(await ask(remote), false);
    assert.equal(
      await ask(`mdimg://doc/?r=x&p=${encodeURIComponent(remote)}`),
      false,
    );
    assert.equal(hits, 0);
  });

  await check(
    'internet images load only after asking, per document',
    async () => {
      hits = 0;
      write('evil/b.md', `# B\n\n![x](${remote})`);
      await open(write('evil/a.md', `# A\n\n![빌드 상태](${remote})`));
      assert.equal(await hidden('#docRemote'), false);
      assert.equal(hits, 0);
      await click('#btnDocRemote');
      await waitFor('remote image', () =>
        js(`document.querySelector('#docBody img')?.naturalWidth > 0`),
      );
      assert.equal(await hidden('#docRemote'), true);
      hits = 0;
      await open(path.join(dir, 'evil', 'b.md'));
      assert.equal(await hidden('#docRemote'), false);
      assert.equal(hits, 0);
    },
  );

  await check('old Korean encoding, empty and missing files', async () => {
    // "# 한글" (CP949)
    await open(
      write('odd/cp949.md', Buffer.from([0x23, 0x20, 0xc7, 0xd1, 0xb1, 0xdb])),
    );
    assert.equal(await text('#docBody h1'), '한글');
    await open(write('odd/empty.md', ''));
    assert.equal(await text('.doc-note'), '빈 문서예요');
    await open(path.join(dir, 'odd', 'none.md'));
    assert.equal(await text('.doc-note'), '파일을 읽을 수 없어요');
  });

  await check('a document can be kept, then opens from the board', async () => {
    await open(write('보관/보관.md', '# 보관할 글'));
    await click('#btnDocKeep');
    await waitFor('kept', () => store.items.some((i) => i.title === '보관.md'));
    const item = store.items.find((i) => i.title === '보관.md');
    assert.ok(item);
    await js(`__seorap.setMode('board')`);
    const card = `.card[data-id="${item.id}"]`;
    await waitFor('card', () => js(`!!document.querySelector('${card}')`));
    await js(
      `document.querySelector('${card}').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`,
    );
    await waitFor(
      'docs mode',
      async () => (await hidden('#viewDocs .pane')) === false,
    );
    await waitFor('from board', () =>
      js(`!document.querySelector('#btnDocKeep')`),
    );
    assert.equal(await text('#docBody h1'), '보관할 글');
  });

  await check('the list folds and stays folded', async () => {
    await js(
      `document.dispatchEvent(new KeyboardEvent('keydown', { key: '\\\\', ctrlKey: true, cancelable: true }))`,
    );
    await waitFor('folded', () =>
      js(`!!document.querySelector('#viewDocs .side.collapsed')`),
    );
    await click('#btnDocSidebar');
    await waitFor('unfolded', () =>
      js(`!document.querySelector('#viewDocs .side.collapsed')`),
    );
  });

  await check('the editor is the one chosen in settings', async () => {
    const real = dialog.showOpenDialog.bind(dialog);
    const answer = (picked: string | null): void => {
      dialog.showOpenDialog = () =>
        Promise.resolve({
          canceled: picked === null,
          filePaths: picked ? [picked] : [],
        });
    };
    const editor = (): Promise<unknown> =>
      js(`document.querySelector('#optEditor').value`);
    const choose = (value: string): Promise<unknown> =>
      js(`(() => {
        const el = document.querySelector('#optEditor');
        el.value = ${JSON.stringify(value)};
        el.dispatchEvent(new Event('change', { bubbles: true }));
      })()`);
    const file = write('edit/고칠 글.md', '# 고칠 글');
    await open(file);
    await js('__seorap.openSettings()');
    await waitFor('settings', () =>
      js(`!!document.querySelector('#optEditor')`),
    );
    assert.equal(await editor(), 'vscode');
    await choose('notepad');
    await waitFor('notepad', async () => (await editor()) === 'notepad');
    answer(null); // 취소하면 그대로
    await choose('pick');
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(await editor(), 'notepad');
    answer(file); // 프로그램이 아닌 것
    await choose('pick');
    await waitFor('refused', async () =>
      String(await js('document.body.innerText')).includes(
        '바로가기를 골라 주세요',
      ),
    );
    assert.equal(await editor(), 'notepad');
    // 받은 파일 이름을 적어 두는 가짜 편집기. 바로가기로 고른다.
    const exe = path.join(dir, 'edit', '내 편집기.exe');
    fs.copyFileSync(
      path.join(
        process.env['SystemRoot'] ?? 'C:\\Windows',
        'System32',
        'where.exe',
      ),
      exe,
    );
    const link = path.join(dir, 'edit', '편집기.lnk');
    assert.ok(shell.writeShortcutLink(link, { target: exe }));
    answer(link);
    await choose('pick');
    await waitFor('picked', async () =>
      String(await editor())
        .toLowerCase()
        .endsWith('내 편집기.exe'),
    );
    await js(
      `document.querySelector('#optEditor').scrollIntoView({ block: 'center' })`,
    );
    await shot('settings-editor');
    dialog.showOpenDialog = real;
    assert.equal(await js('scrap.docs.edit()'), null);
    // 프로그램이 지워졌으면 다른 것을 열지 않고 알려 준다.
    await waitFor('deleted', () => {
      try {
        fs.rmSync(exe);
        return true;
      } catch {
        return false; // 아직 실행 중
      }
    });
    assert.match(String(await js('scrap.docs.edit()')), /다시 골라/);
    await js(`scrap.setSettings({ docs: { editor: 'vscode' } })`);
    await js('__seorap.closeAllModals()');
  });

  // ---------- 엣지케이스 ----------
  const alive = (): Promise<unknown> =>
    js(
      `!!document.querySelector('.rail') && !!document.querySelector('#docBody')`,
    );

  await check('clicking the open document again keeps its images', async () => {
    const file = write('edge/again.md', `# 다시\n\n![x](${remote})`);
    await open(file);
    await click('#btnDocRemote');
    const loaded = `document.querySelector('#docBody img')?.naturalWidth > 0`;
    await waitFor('loaded', () => js(loaded));
    await open(file);
    await new Promise((r) => setTimeout(r, 300));
    assert.ok(await js(loaded));
  });

  await check('right-clicking a link does not follow it', async () => {
    write('edge/target.md', '# 대상');
    await open(write('edge/link.md', '# 링크\n\n[대상](target.md)'));
    await js(
      `document.querySelector('#docBody a').dispatchEvent(new MouseEvent('auxclick', { button: 2, bubbles: true, cancelable: true }))`,
    );
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(await text('#docTitle'), 'link.md');
  });

  await check(
    'a link to a heading in another document scrolls there',
    async () => {
      write(
        'edge/far.md',
        `# 위\n\n${'긴 글\n\n'.repeat(60)}## 아래 제목\n\n${'끝\n\n'.repeat(40)}`,
      );
      await open(write('edge/from.md', '# 출발\n\n[가기](far.md#아래-제목)'));
      await click('#docBody a');
      await title('far.md');
      await waitFor('scrolled', () =>
        js(`document.querySelector('#docScroll').scrollTop > 200`),
      );
    },
  );

  await check(
    'fast switching never mixes a title with other text',
    async () => {
      const files = Array.from({ length: 12 }, (_, i) =>
        write(
          `fast/n${i}.md`,
          `# n${i}.md\n\n${'글\n\n'.repeat(i % 3 ? 5 : 3000)}`,
        ),
      );
      await js(`(() => {
      window.mixed = [];
      window.obs = new MutationObserver(() => {
        const a = document.querySelector('#docTitle').textContent;
        const b = document.querySelector('#docBody h1')?.textContent;
        if (/^n\\d/.test(a) && a !== b) window.mixed.push(a + '/' + b);
      });
      window.obs.observe(document.querySelector('#viewDocs .pane'), { childList: true, subtree: true, characterData: true });
    })()`);
      await js(
        `${JSON.stringify(files)}.forEach((f) => void scrap.docs.open(f))`,
      );
      await title('n11.md');
      await waitFor(
        'last text',
        async () => (await text('#docBody h1')) === 'n11.md',
      );
      await new Promise((r) => setTimeout(r, 300));
      assert.equal(await text('#docTitle'), 'n11.md');
      await js('window.obs.disconnect()');
      assert.deepEqual(await js('window.mixed'), []);
    },
  );

  await check(
    'hostile or broken documents do not take the app down',
    async () => {
      const cases: Record<string, string | Buffer> = {
        quotes: `${'>'.repeat(20_000)} 글`,
        lists: Array.from(
          { length: 1500 },
          (_, i) => `${' '.repeat(i * 2)}- x`,
        ).join('\n'),
        brackets: '['.repeat(20_000),
        stars: '*a '.repeat(20_000),
        ticks: `${'`'.repeat(20_000)}a`,
        html: '<div>'.repeat(5_000),
        table: `|${'a|'.repeat(500)}\n|${'-|'.repeat(500)}\n${`|${'b|'.repeat(500)}\n`.repeat(50)}`,
        binary: Buffer.from(
          Array.from({ length: 60_000 }, (_, i) => (i * 7919) % 256),
        ),
        front: '---\n: [\n---\n# 제목',
        unclosed: '---\ntitle: x\n\n# 제목',
      };
      const slow: string[] = [];
      // 해석하는 동안에도 화면은 움직여야 한다.
      await js(`(() => {
      let last = performance.now();
      window.stall = 0;
      window.beat = setInterval(() => {
        const now = performance.now();
        window.stall = Math.max(window.stall, now - last);
        last = now;
      }, 20);
    })()`);
      for (const [name, body] of Object.entries(cases)) {
        const t0 = Date.now();
        await open(write(`hostile/${name}.md`, body));
        assert.ok(await alive(), name);
        const ms = Date.now() - t0;
        if (ms > 7000) slow.push(`${name} ${ms}ms`);
      }
      assert.deepEqual(slow, []);
      const stall = Number(
        await js('clearInterval(window.beat), window.stall'),
      );
      console.log('  longest stall ms:', Math.round(stall));
      assert.ok(stall < 5000, `stalled ${stall}ms`);
    },
  );

  await check('a large document opens, a too large one explains', async () => {
    const part =
      '## 제목\n\n본문 **굵게** `code` [링크](a.md)\n\n- 하나\n- 둘\n\n';
    const t0 = Date.now();
    await open(write('big/big.md', part.repeat(6_000)));
    console.log('  large document ms:', Date.now() - t0);
    await open(write('big/huge.md', 'x'.repeat(5 * 1024 * 1024 + 1)));
    assert.equal(
      await text('.doc-note'),
      '5MB가 넘는 문서는 여기서 열 수 없어요',
    );
  });

  await check('a file that appears later or is odd-named opens', async () => {
    const late = path.join(dir, 'edge', '나중.md');
    await open(late);
    assert.equal(await text('.doc-note'), '파일을 읽을 수 없어요');
    write('edge/나중.md', '# 생김');
    await waitFor(
      'appeared',
      async () => (await text('#docBody h1')) === '생김',
    );
    write('edge/a#b 100%.png', fs.readFileSync(ICON));
    await open(
      write(
        "edge/이름 #1 100% (사본) [x] & 'q'.md",
        '# 이상한 이름\n\n![x](<a%23b 100%25.png>)',
      ),
    );
    await waitFor('odd image', () =>
      js(`document.querySelector('#docBody img').naturalWidth > 0`),
    );
  });

  await check('long words and names do not stretch the window', async () => {
    await open(
      write(
        `edge/${'긴이름'.repeat(25)}.md`,
        `# ${'가'.repeat(300)}\n\n${'x'.repeat(2000)}\n\n\`${'y'.repeat(800)}\`\n\n| ${'z'.repeat(400)} | b |\n|--|--|\n| 1 | 2 |`,
      ),
    );
    assert.deepEqual(
      await js(`['#docScroll', '#docList', '#app'].map((q) => {
        const e = document.querySelector(q);
        return e.scrollWidth - e.clientWidth;
      })`),
      [0, 0, 0],
    );
  });

  await check('a deleted folder empties, and comes back', async () => {
    const folder = path.dirname(write('gone/g.md', '# g'));
    await add(folder);
    await waitFor(
      'added',
      async () =>
        String(await names()).startsWith('gone/') ||
        String(await names()).includes('gone/|g'),
    );
    await fs.promises.rm(folder, { recursive: true, maxRetries: 10 });
    await waitFor(
      'emptied',
      async () =>
        !String(await names()).includes('gone/|g|') &&
        !String(await names()).endsWith('gone/|g'),
    );
    assert.equal(await text('#docBody h1'), 'g');
    write('gone/back.md', '# 돌아옴');
    await add(folder);
    await waitFor('back', async () =>
      String(await names()).includes('gone/|back'),
    );
    // 넣어 둔 채로 지워졌다 다시 생겨도 화면에 들어오면 따라잡는다.
    await fs.promises.rm(folder, { recursive: true, maxRetries: 10 });
    await waitFor(
      'emptied twice',
      async () => !String(await names()).includes('gone/|back'),
    );
    write('gone/back.md', '# 돌아옴');
    await js(`__seorap.setMode('board')`);
    await js(`__seorap.setMode('docs')`);
    await waitFor('caught up', async () =>
      String(await names()).includes('gone/|back'),
    );
    write('gone/more.md', '# 더');
    await waitFor('watched again', async () =>
      String(await names()).includes('back|more'),
    );
  });

  await check(
    'the same place in other letter case is not listed twice',
    async () => {
      const folder = path.dirname(write('Case/One.md', '# 1'));
      await add(folder);
      await add(folder.toUpperCase());
      await add(`${folder}${path.sep}`);
      await js(
        `scrap.docs.open(${JSON.stringify(path.join(folder, 'one.MD'))})`,
      );
      await new Promise((r) => setTimeout(r, 300));
      const list = String(await names())
        .toLowerCase()
        .split('|');
      assert.equal(list.filter((n) => n === 'case/').length, 1);
      assert.equal(list.filter((n) => n === 'one').length, 1);
    },
  );

  await check('labels fit in English at every size', async () => {
    await js(`scrap.setSettings({ language: 'en' })`);
    await waitFor(
      'english',
      async () =>
        (await text('.rail-btn[data-mode="docs"] span')) === 'Markdown',
    );
    for (const [w, h] of [
      [1120, 740],
      [720, 480],
    ] as const) {
      win.setContentSize(w, h);
      await new Promise((r) => setTimeout(r, 200));
      const tight =
        await js(`[...document.querySelectorAll('.rail-btn:not([hidden])')].map((b) => {
        const s = b.querySelector('span').getBoundingClientRect(), o = b.getBoundingClientRect();
        return [b.innerText.trim(), Math.round(Math.min(s.left - o.left, o.right - s.right) * 10) / 10];
      }).filter(([, gap]) => gap < 4)`);
      assert.deepEqual(tight, [], `${w}x${h}`);
      assert.deepEqual(
        await js(
          `[...document.querySelectorAll('#viewDocs button')].filter((b) => b.scrollWidth > b.clientWidth).map((b) => b.id)`,
        ),
        [],
      );
      await shot(`docs-en-${w}`);
    }
    await js(`scrap.setSettings({ language: 'ko' })`);
    win.setContentSize(1120, 740);
  });

  await check('opening from Explorer shows the docs screen', async () => {
    const times: number[] = [];
    for (const n of ['x.md', 'y.md', 'z.md']) {
      const file = write(`탐색기 폴더/${n}`, `# ${n}`);
      await js(`__seorap.setMode('board')`);
      win.hide();
      const t0 = Date.now();
      launch(file);
      await waitFor(
        n,
        async () => win.isVisible() && (await text('#docBody h1')) === n,
      );
      times.push(Date.now() - t0);
      assert.equal(await hidden('#viewDocs .pane'), false);
    }
    console.log('  launch to visible ms:', times.join(', '));
  });

  await check('the menu fits the smallest window', async () => {
    win.setContentSize(720, 480);
    await new Promise((r) => setTimeout(r, 200));
    assert.ok(
      await js(
        `document.querySelector('#railSettings').getBoundingClientRect().bottom <= innerHeight`,
      ),
    );
    await shot('docs-small');
  });

  server.close();
  // 지켜보던 폴더라 서랍이 손을 뗄 때까지 잠깐 지워지지 않을 수 있다.
  await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 10 });
  console.log(failures.length ? `failed: ${failures.length}` : 'all passed');
  app.exit(failures.length ? 1 : 0);
}
