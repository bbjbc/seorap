// 캘린더·플래너·알림 창 기능 점검. 클립보드를 쓰지 않아서 개발 PC 에서 따로 돌려도 안전하다.
// SEORAP_SHOT_DIR 를 주면 화면도 같이 캡처한다.
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import type { BrowserWindow } from 'electron';
import type { DebugContext } from '../src/main/main';
import { addDays, addMonths, dayOf, sundayOf } from '../src/shared/plan';

export default async function run({
  app,
  win,
  store,
  planner,
  reminders,
  reminderWin,
}: DebugContext): Promise<void> {
  const js = (code: string, w: BrowserWindow = win): Promise<unknown> =>
    w.webContents.executeJavaScript(code, true);
  const waitFor = async (label: string, cond: () => unknown): Promise<void> => {
    const deadline = Date.now() + 8000;
    for (;;) {
      if (await cond()) return;
      if (Date.now() > deadline) throw new Error(`timed out: ${label}`);
      await new Promise((r) => setTimeout(r, 40));
    }
  };
  const shotDir = process.env['SEORAP_SHOT_DIR'];
  const shot = async (name: string, w = win): Promise<void> => {
    if (!shotDir) return;
    await new Promise((r) => setTimeout(r, 400)); // 여는 애니메이션이 끝난 뒤
    fs.mkdirSync(shotDir, { recursive: true });
    const img = await w.webContents.capturePage();
    fs.writeFileSync(path.join(shotDir, `${name}.png`), img.toPNG());
  };
  const failures: string[] = [];
  const check = async (
    name: string,
    fn: () => Promise<void>,
  ): Promise<void> => {
    try {
      await js('__seorap.resetUi()');
      await fn();
      console.log('[test] PASS', name);
    } catch (err) {
      failures.push(name);
      console.log('[test] FAIL', name, '-', err);
      await shot(`fail-${failures.length}`);
    }
  };
  /** React 가 알아채도록 실제 입력처럼 값을 넣는다. */
  const fill = (selector: string, value: string): Promise<unknown> =>
    js(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
  const click = (selector: string): Promise<unknown> =>
    js(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const has = (selector: string): Promise<unknown> =>
    js(`!!document.querySelector(${JSON.stringify(selector)})`);
  /** 누르면 창이 바로 닫혀 응답이 오지 않을 수 있으므로 기다리지 않는다. */
  const press = (w: BrowserWindow, action: Seorap.ReminderAction): void =>
    void js(
      `document.querySelector('[data-action="${action}"]').click()`,
      w,
    ).catch(() => undefined);
  const formOpen = '#planForm:not([hidden]) form';

  const today = dayOf(new Date());
  // 이번 달 한가운데 주. 다음 주까지 월 보기에 늘 들어 있어서 월말에 돌려도 결과가 같다.
  const midweek = sundayOf(`${today.slice(0, 8)}15`);

  await waitFor('boot', () => js('!!window.__seorap?.booted()'));
  await js(`scrap.setSettings({ language: 'ko' })`);
  win.setContentSize(1120, 740);

  await check('an event spanning days is saved from the form', async () => {
    await js(`__seorap.setMode('calendar')`);
    await waitFor('month', () => has('.mo-week'));
    await click('#calNew');
    await waitFor('form', () => has(formOpen));
    await click('#pfSave');
    await waitFor('title error', () =>
      js(`document.getElementById('pfError').textContent !== ''`),
    );
    await fill('#pfTitle', '제주 여행');
    await fill('#pfStart', addDays(midweek, 6));
    await fill('#pfEnd', addDays(midweek, 9));
    await shot('form-event');
    await click('#pfAllDay');
    await click('#pfSave');
    await waitFor('saved', () => planner.get().events.length === 1);
    const e = planner.get().events[0];
    assert(e?.allDay && e.end === addDays(midweek, 9), JSON.stringify(e));
    // 주를 넘기므로 막대가 두 토막으로 보인다.
    await waitFor('two pieces', () =>
      js(`document.querySelectorAll('[data-event="${e.id}"]').length === 2`),
    );
    assert.strictEqual(await has(formOpen), false, 'form closed');
  });

  await check('clicking an event opens it, and saving edits it', async () => {
    await click('.cal-chip.bar');
    await waitFor('form', () => has(formOpen));
    assert.strictEqual(
      await js(`document.getElementById('pfTitle').value`),
      '제주 여행',
    );
    await fill('#pfTitle', '제주도');
    await click('#pfSave');
    await waitFor('renamed', () => planner.get().events[0]?.title === '제주도');
    assert.strictEqual(planner.get().events.length, 1);
  });

  await check('week view lays out timed events', async () => {
    const base = {
      allDay: false,
      alarm: null,
      link: null,
      start: today,
      end: today,
    } as const;
    for (const [title, startTime, endTime, color] of [
      ['팀 회의', '10:00', '11:30', 'blue'],
      ['전화', '11:00', '12:00', 'pink'],
      ['운동', '14:00', '15:00', 'green'],
    ] as const)
      await js(
        `scrap.planner.saveEvent(${JSON.stringify({ ...base, title, startTime, endTime, color })})`,
      );
    await click('#calView [data-v="week"]');
    await waitFor('blocks', () =>
      js(`document.querySelectorAll('.wk-block').length === 3`),
    );
    const widths = (await js(
      `[...document.querySelectorAll('.wk-block')].map((b) => b.offsetWidth)`,
    )) as number[];
    assert(
      (widths[0] ?? 0) < (widths[2] ?? 0) * 0.6,
      `widths ${widths.join()}`,
    );
    await shot('week');
    await js(`document.querySelector('.wk-day').dispatchEvent(new MouseEvent('click', {
      bubbles: true,
      clientY: document.querySelector('.wk-day').getBoundingClientRect().top + 44 * 9.6,
    }))`);
    await waitFor('form', () => has(formOpen));
    assert.deepStrictEqual(
      await js(
        `['pfStart', 'pfStartTime', 'pfEndTime'].map((id) => document.getElementById(id).value)`,
      ),
      [sundayOf(today), '09:30', '10:30'],
    );
    await js('__seorap.resetUi()');
    await click('#calView [data-v="month"]');
  });

  await check('a crowded day folds into "more"', async () => {
    for (let i = 0; i < 8; i++)
      await js(
        `scrap.planner.saveTask({ title: '할 일 ${i}', day: '${today}' })`,
      );
    await waitFor('more', () => has('.mo-more'));
    await shot('month');
    // 접힌 줄까지 칸 안에 들어와야 한다.
    assert.strictEqual(
      await js(`[...document.querySelectorAll('.mo-more')].every((b) =>
        b.getBoundingClientRect().bottom <= b.parentElement.getBoundingClientRect().bottom)`),
      true,
      'label is not clipped',
    );
    for (const t of planner.get().tasks.slice(3))
      await js(`scrap.planner.remove('task', '${t.id}')`);
  });

  await check('what belongs to another month is dimmed', async () => {
    // 1일이 일요일이 아닌 달을 고른다. 그래야 앞 달의 마지막 날이 같이 보인다.
    let first = addMonths(today, 1);
    let steps = 1;
    while (sundayOf(first) === first) {
      first = addMonths(first, 1);
      steps++;
    }
    const eve = addDays(first, -1);
    const base = {
      allDay: true,
      startTime: '09:00',
      endTime: '10:00',
      alarm: null,
      link: null,
      color: 'green',
    };
    for (const [title, start, end] of [
      ['지난달', eve, eve],
      ['걸친 일정', eve, first],
      ['이번 달', first, first],
    ])
      await js(
        `scrap.planner.saveEvent(${JSON.stringify({ ...base, title, start, end })})`,
      );
    await js(`__seorap.setMode('calendar')`);
    await click('#calView [data-v="month"]');
    for (let i = 0; i < steps; i++) await click('#calNext');
    const look = (title: string): Promise<unknown> =>
      js(`(() => {
        const s = getComputedStyle(document.querySelector('.cal-chip[title="${title}"]'));
        return [Number(s.opacity) < 1, s.maskImage !== 'none'];
      })()`);
    await waitFor('shown', () => has('.cal-chip[title="이번 달"]'));
    await shot('other-month');
    assert.deepStrictEqual(await look('지난달'), [true, false]);
    assert.deepStrictEqual(await look('걸친 일정'), [false, true]);
    assert.deepStrictEqual(await look('이번 달'), [false, false]);
    for (const e of planner.get().events.slice(-3))
      await js(`scrap.planner.remove('event', '${e.id}')`);
    for (let i = 0; i < steps; i++) await click('#calPrev');
  });

  await check('holidays are marked, and can be turned off', async () => {
    const day = `${today.slice(0, 4)}-12-25`;
    await js(`__seorap.setMode('calendar')`);
    // 이번 달이 언제든 12월까지 넘겨서 본다.
    for (let m = Number(today.slice(5, 7)); m < 12; m++)
      await click('#calNext');
    await waitFor('christmas', () =>
      js(
        `document.querySelector('.mo-day.off[data-day="${day}"] em')?.textContent === '성탄절'`,
      ),
    );
    await js('__seorap.openSettings()');
    await waitFor('settings', () => has('#optHolidays'));
    await js(`document.getElementById('optHolidays').scrollIntoView()`);
    await shot('settings');
    await click('#optHolidays');
    await waitFor(
      'unmarked',
      async () => !(await has(`.mo-day.off[data-day="${day}"]`)),
    );
    await click('#optHolidays');
    await js('__seorap.resetUi()');
  });

  await check('planner: add, check off, drag, overdue', async () => {
    await js(
      `scrap.planner.saveTask({ title: '여권 사진', day: '${addDays(today, -9)}' })`,
    );
    await js(`__seorap.setMode('planner')`);
    await waitFor('overdue', () => has('#overdue .pl-task'));
    await click('[data-day="undated"] .pl-add');
    await waitFor('input', () => has('[data-day="undated"] input.pl-add'));
    await fill('[data-day="undated"] input.pl-add', '책 정리');
    await js(`document.querySelector('[data-day="undated"] input.pl-add').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`);
    await waitFor('added', () => has('[data-day="undated"] .pl-task'));
    await click(`[data-day="${today}"] .pl-task input`);
    await waitFor('done', () => planner.get().tasks.some((t) => t.done));

    const id = planner.get().tasks.find((t) => t.title === '여권 사진')?.id;
    await js(`(() => {
      const dataTransfer = new DataTransfer();
      const fire = (el, type) => el.dispatchEvent(
        new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }));
      const to = document.querySelector('.pl-list[data-day="${today}"]');
      fire(document.querySelector('#overdue [data-task="${id}"]'), 'dragstart');
      fire(to, 'dragenter');
      fire(to, 'dragover');
      fire(to, 'drop');
    })()`);
    await waitFor('moved', () => planner.task(id ?? '')?.day === today);
    await waitFor('overdue gone', async () => !(await has('#overdue')));
    assert.strictEqual(
      await js(`document.getElementById('dropOverlay').hidden`),
      true,
      'the file drop overlay stays away',
    );
    assert.strictEqual(store.items.length, 0, 'nothing was saved to the board');
    await js(
      `scrap.planner.saveTask({ title: '영수증 정리', day: '${addDays(today, -2)}' })`,
    );
    await shot('planner');
  });

  await check('Ctrl+1 to Ctrl+6 follow the order of the rail', async () => {
    const order = ['board', 'notes', 'calendar', 'planner', 'docs', 'vault'];
    for (const [i, mode] of order.entries()) {
      const key = { keyCode: String(i + 1), modifiers: ['control' as const] };
      win.webContents.sendInputEvent({ type: 'keyDown', ...key });
      win.webContents.sendInputEvent({ type: 'keyUp', ...key });
      await waitFor(mode, () =>
        js(`document.getElementById('app').dataset.mode === '${mode}'`),
      );
    }
  });

  await check('shortcuts work with CapsLock on', async () => {
    // CapsLock 이 켜진 것처럼 대문자 key 를 보낸다.
    const press = (key: string): Promise<unknown> =>
      js(
        `document.dispatchEvent(new KeyboardEvent('keydown', { key: '${key}', ctrlKey: true, cancelable: true }))`,
      );
    await js(`__seorap.setMode('calendar')`);
    await press('N');
    await waitFor('event form', () => has(formOpen));
    await js('__seorap.resetUi()');
    await press('K');
    await waitFor('switcher', () => has('#switcher:not([hidden])'));
  });

  await check('Ctrl+N adds a vault entry only when unlocked', async () => {
    const press = (): Promise<unknown> =>
      js(
        `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', ctrlKey: true, cancelable: true }))`,
      );
    const count = (): Promise<unknown> => js('__seorap.vaultEntryIds().length');
    await js(`__seorap.setMode('vault')`);
    await press();
    assert.strictEqual(await count(), 0);
    await js(`scrap.vault.setup('Correct-Horse-Battery-9')`);
    await js('__seorap.refreshVault()');
    await press();
    await waitFor('entry', async () => (await count()) === 1);
    await js('scrap.vault.lock()');
  });

  await check('Sundays and Saturdays are colored in every view', async () => {
    const tones = (selector: string): Promise<unknown> =>
      js(
        `[...document.querySelectorAll('${selector}')].map((el) => getComputedStyle(el).color)`,
      );
    await js(`scrap.setSettings({ calendar: { holidays: false } })`);
    await js(`__seorap.setMode('planner')`);
    await waitFor('planner', () => has('.pl-day'));
    // 오늘 칸은 강조색이라 다음 주를 본다.
    await click('#viewPlanner .icon-btn:nth-of-type(2)');
    await waitFor('next week', async () => !(await has('.pl-day.today')));
    const planner7 = (await tones('.pl-day header b')) as string[];
    await shot('planner-weekend');
    await js(`__seorap.setMode('calendar')`);
    await click('#calView button:last-child');
    await waitFor('week', () => has('.wk-head b'));
    await click('#calNext');
    await waitFor('next week', async () => !(await has('.wk-head .today')));
    const week7 = (await tones('.wk-head b')) as string[];
    await shot('week-weekend');
    for (const c of [planner7, week7]) {
      assert.strictEqual(c.length, 7);
      assert.strictEqual(c[0], 'rgb(255, 123, 123)');
      assert.notStrictEqual(c[6], c[1]);
      assert.notStrictEqual(c[6], c[0]);
    }
    await click('#calView button:first-child');
    await js(
      `document.querySelectorAll('.viewbar .btn.ghost').forEach((b) => b.click())`,
    );
    await js(`__seorap.setMode('planner')`);
    await waitFor('planner', () => has('.pl-day'));
    await js(`document.querySelector('#viewPlanner .viewbar .btn').click()`);
    await js(`scrap.setSettings({ calendar: { holidays: true } })`);
  });

  await check('half-typed to-dos survive leaving with a shortcut', async () => {
    await js(`__seorap.setMode('planner')`);
    await click(`[data-day="${today}"] .pl-add`);
    await waitFor('input', () => has('input.pl-add'));
    await fill('input.pl-add', '쓰다 만 할 일');
    win.webContents.sendInputEvent({
      type: 'keyDown',
      keyCode: '3',
      modifiers: ['control'],
    });
    win.webContents.sendInputEvent({
      type: 'keyUp',
      keyCode: '3',
      modifiers: ['control'],
    });
    await waitFor('calendar', () => has('.mo-week'));
    await waitFor(
      'saved once',
      () =>
        planner.get().tasks.filter((t) => t.title === '쓰다 만 할 일')
          .length === 1,
    );
    await js(`__seorap.setMode('planner')`);
  });

  await check(
    'a real mouse can start dragging a to-do by its title',
    async () => {
      const dbg = win.webContents.debugger;
      dbg.attach();
      try {
        const at = (await js(`(() => {
        const r = document.querySelector('.pl-list[data-day="${today}"] .pl-title').getBoundingClientRect();
        return { x: r.x + 12, y: r.y + r.height / 2 };
      })()`)) as { x: number; y: number };
        let started = false;
        dbg.on('message', (_e, method) => {
          if (method === 'Input.dragIntercepted') started = true;
        });
        await dbg.sendCommand('Input.setInterceptDrags', { enabled: true });
        const mouse = (type: string, dx: number): Promise<unknown> =>
          dbg.sendCommand('Input.dispatchMouseEvent', {
            type,
            x: at.x + dx,
            y: at.y,
            button: 'left',
            buttons: 1,
            clickCount: 1,
          });
        await mouse('mousePressed', 0);
        for (const dx of [4, 12, 24, 40]) await mouse('mouseMoved', dx);
        await waitFor('drag started', () => started);
        await mouse('mouseReleased', 40);
      } finally {
        dbg.detach();
      }
    },
  );

  await check('a linked note is shown and can be opened', async () => {
    const note = await store.addText('플래너 시안 피드백', { note: true });
    await js(
      `scrap.planner.saveTask({ title: '시안 검토', day: '${today}', alarm: '23:59', link: '${note?.item.id}' })`,
    );
    await waitFor('tag', () => has('.pl-tags .link'));
    const task = planner.get().tasks.at(-1);
    await click(`[data-day="${today}"] [data-task="${task?.id}"]`);
    await waitFor('form', () => has(`${formOpen} .pf-link`));
    await shot('form-task');
    await click('.pf-link-open');
    await waitFor('note opened', () =>
      js(`__seorap.noteId() === '${note?.item.id}'`),
    );
    assert.strictEqual(await has(formOpen), false, 'form closed');
  });

  await check('an alert shows, and its buttons work', async () => {
    const event = planner.get().events.find((e) => e.title === '운동');
    assert(event);
    planner.snooze([{ kind: 'event', id: event.id, at: Date.now() + 200 }]);
    reminders.check();
    await waitFor('window', () => reminderWin()?.isVisible());
    const w = reminderWin();
    assert(w);
    await shot('reminder', w);
    assert.strictEqual(
      await js(`document.querySelector('.title').textContent`, w),
      '운동',
    );
    await waitFor('the window fits the card', () =>
      js(`document.documentElement.scrollHeight <= innerHeight`, w),
    );
    press(w, 'open');
    await waitFor('closed', () => reminderWin() === null);
    await waitFor('form', () => has(formOpen));
    assert.strictEqual(
      await js(`document.getElementById('pfTitle').value`),
      '운동',
    );
  });

  await check(
    'answering one of several alerts leaves the rest still',
    async () => {
      const list = planner.get().events.slice(1);
      planner.snooze(
        list.map((e) => ({
          kind: 'event' as const,
          id: e.id,
          at: Date.now() - 1,
        })),
      );
      reminders.check();
      await waitFor('window', () => reminderWin()?.isVisible());
      const w = reminderWin();
      assert(w);
      await waitFor('cards', () =>
        js(`document.querySelectorAll('.card').length === ${list.length}`, w),
      );
      await js(
        `window.last = document.querySelector('.card:last-child'); window.bar = 0;
      (function watch() {
        window.bar = Math.max(window.bar, innerWidth - document.documentElement.clientWidth);
        requestAnimationFrame(watch);
      })(); 0`,
        w,
      );
      press(w, 'ok');
      await waitFor('one less', () =>
        js(
          `document.querySelectorAll('.card').length === ${list.length - 1}`,
          w,
        ),
      );
      await waitFor('the window fits again', () =>
        js(`document.documentElement.scrollHeight <= innerHeight`, w),
      );
      assert.strictEqual(
        await js('window.last.isConnected', w),
        true,
        'same card',
      );
      assert.strictEqual(await js('window.bar', w), 0, 'no scrollbar');
      reminders.dismiss(list.map((e) => `event:${e.id}`));
      await waitFor('closed', () => reminderWin() === null);
    },
  );

  await check('several missed alerts share one card', async () => {
    const list = planner.get().events.slice(1);
    const at = Date.now() - 60 * 60_000;
    planner.snooze(list.map((e) => ({ kind: 'event' as const, id: e.id, at })));
    reminders.check();
    await waitFor('window', () => reminderWin()?.isVisible());
    const w = reminderWin();
    assert(w);
    assert.deepStrictEqual(
      await js(
        `['.card', '.line'].map((s) => document.querySelectorAll(s).length)`,
        w,
      ),
      [1, list.length],
    );
    await shot('reminder-missed', w);
    press(w, 'ok');
    await waitFor('closed', () => reminderWin() === null);
  });

  await check('everything fits in the smallest window', async () => {
    win.setSize(720, 480);
    await js(`__seorap.setMode('calendar')`);
    await waitFor('resized', () => js('innerWidth <= 720'));
    await shot('small-month');
    assert.strictEqual(
      await js(
        `document.getElementById('railSettings').getBoundingClientRect().bottom <= innerHeight`,
      ),
      true,
      'settings button is reachable',
    );
    await click('#calNew');
    await waitFor('form', () => has(formOpen));
    await shot('small-form');
    assert.strictEqual(
      await js(
        `document.getElementById('pfSave').getBoundingClientRect().bottom <= innerHeight`,
      ),
      true,
      'save button is reachable',
    );
    await js(`__seorap.setMode('planner')`);
    await js('__seorap.resetUi()');
    await waitFor('planner', () => has('.pl-day.today'));
    assert.strictEqual(
      await js(`(() => {
        const day = document.querySelector('.pl-day.today').getBoundingClientRect();
        return day.width >= 100 && day.right <= innerWidth + 1;
      })()`),
      true,
      'today is visible and readable',
    );
    await shot('small-planner');
  });

  console.log(
    failures.length
      ? `[test] FAILED: ${failures.join(', ')}`
      : '[test] ALL PASSED',
  );
  app.exit(failures.length ? 1 : 0);
}
