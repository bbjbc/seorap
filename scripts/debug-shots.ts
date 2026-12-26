// 개발용: 시드 데이터를 넣고 각 화면을 캡처한다. main 이 SEORAP_DEBUG_SCRIPT 로 불러온다.

import fs from 'node:fs';
import path from 'node:path';
import { nativeImage } from 'electron';
import type { DebugContext } from '../src/main/main';
import { addDays, dayOf, sundayOf } from '../src/shared/plan';

const ROOT = path.join(__dirname, '..', '..');

export default async function run({
  app,
  win,
  store,
  vault,
  planner,
  showToast,
  toastWin,
}: DebugContext): Promise<void> {
  const out = process.env['SEORAP_SHOT_DIR'];
  if (!out) throw new Error('SEORAP_SHOT_DIR 가 필요해요');
  fs.mkdirSync(out, { recursive: true });
  const sleep = (ms: number): Promise<void> =>
    new Promise((r) => setTimeout(r, ms));
  const shot = async (name: string): Promise<void> => {
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(out, `${name}.png`), img.toPNG());
    console.log('shot', name);
  };
  const js = (code: string): Promise<unknown> =>
    win.webContents.executeJavaScript(code, true);
  // SEORAP_LANG=en 이면 영어 UI 로 찍는다 (README 영문 스크린샷용).
  const lang = process.env['SEORAP_LANG'] === 'en' ? 'en' : 'ko';
  await js(`scrap.setSettings({ language: ${JSON.stringify(lang)} })`);
  const seedText =
    lang === 'en'
      ? {
          checklist:
            'Release checklist\n- back up nginx config\n- check migration order\n  1. users table\n  2. orders table\n- prepare rollback script\n- post in Slack',
          meeting:
            'Meeting notes 9/2\nRequest from the dashboard team: add a weekly report. First draft by next Wednesday.',
          groceries: 'Groceries\nmilk, eggs, tofu, green onions',
          icon: 'App icon',
          wide: 'Wide screenshot',
          tags: ['electron', 'reference'],
          iconTag: 'icon',
        }
      : {
          checklist:
            '배포 체크리스트\n- nginx 설정 백업\n- DB 마이그레이션 순서 확인\n  1. users 테이블\n  2. orders 테이블\n- 롤백 스크립트 준비\n- 슬랙 공지',
          meeting:
            '회의 메모 9/2\n김대리 요청사항: 대시보드에 주간 리포트 추가. 다음 주 수요일까지 초안.',
          groceries: '장보기\n우유, 계란, 두부, 대파',
          icon: '앱 아이콘',
          wide: '와이드 스크린샷',
          tags: ['electron', '참고'],
          iconTag: '아이콘',
        };

  if (!store.items.length) {
    const icon = nativeImage.createFromPath(
      path.join(ROOT, 'assets', 'icon.png'),
    );
    await store.addImage(icon, { source: 'seed', title: seedText.icon });
    await store.addImage(icon.resize({ width: 1600, height: 900 }), {
      source: 'seed',
      title: seedText.wide,
    });
    await store.addText(seedText.checklist, { source: 'manual', note: true });
    await store.addText(seedText.meeting, { source: 'manual', note: true });
    await store.addText(seedText.groceries, { source: 'manual', note: true });
    await store.addText('npx electron-builder --win --x64', {
      source: 'clipboard',
    });
    const link = await store.addText(
      'https://www.electronjs.org/docs/latest/api/clipboard',
      { source: 'clipboard' },
    );
    if (link)
      store.update(link.item.id, {
        linkTitle: 'clipboard | Electron',
        tags: seedText.tags,
      });
    await store.addFile(path.join(ROOT, 'package.json'), { source: 'drop' });
    await store
      .addFile(path.join(ROOT, 'package-lock.json'), { source: 'drop' })
      .catch(() => null);
    const first = store.items[store.items.length - 1];
    if (first)
      store.update(first.id, { pinned: true, tags: [seedText.iconTag] });
    store.flush();
  }

  if (!planner.get().events.length) seedPlans(planner, store, lang === 'en');
  win.setContentSize(1120, 740);

  await sleep(1500);
  // 저장소에 바로 넣은 일정은 화면에 알려지지 않는다. main 의 changePlan 처럼 보내 준다.
  win.webContents.send('planner:changed', planner.get());
  // 설치한 서랍이 켜져 있으면 단축키가 겹쳐 설정 화면에 오류가 뜬다. 찍는 PC 의 사정이라 가린다.
  await win.webContents.insertCSS('#scError { display: none; }');
  await shot('01-board');
  await js(
    `__seorap.setMode('notes'); __seorap.openNote(__seorap.items().find(i => i.type === 'text' && i.note).id);`,
  );
  await sleep(600);
  await shot('02-notes');
  await js(`__seorap.setMode('calendar');`);
  await sleep(600);
  await shot('09-calendar');
  await js(`__seorap.setMode('planner');`);
  await sleep(600);
  await shot('10-planner');
  await js(`scrap.docs.add(${JSON.stringify(seedDocs(out, lang === 'en'))})`);
  await js(`__seorap.setMode('docs');`);
  await sleep(900);
  // 찍는 PC 의 폴더 경로에는 사용자 이름이 들어 있다.
  await js(
    `document.querySelector('.doc-dir').textContent = 'C:\\\\work\\\\guide'`,
  );
  await shot('11-markdown');
  await js(`__seorap.setMode('vault');`);
  await sleep(600);
  await shot('03-vault-setup');
  if (!vault.exists) vault.setup('Correct-Horse-Battery-2026!');
  else vault.unlock('Correct-Horse-Battery-2026!');
  const en = lang === 'en';
  vault.add({
    name: en ? 'AWS root account' : 'AWS 루트 계정',
    username: 'me@example.com',
    password: 'x',
    url: 'https://console.aws.amazon.com',
    notes: en ? 'MFA on phone' : 'MFA는 폰에',
  });
  vault.add({ name: en ? 'Home Wi-Fi' : '집 와이파이', password: 'y' });
  vault.add({ name: 'OpenAI API key', username: 'sk-...', password: 'z' });
  await js(
    `__seorap.refreshVault().then(() => __seorap.selectSecret(__seorap.vaultEntryIds()[0]))`,
  );
  await sleep(900);
  await shot('04-vault-open');
  await js(`__seorap.setMode('board'); __seorap.openSettings();`);
  await sleep(700);
  await shot('05-settings');
  await js(
    `__seorap.closeAllModals(); __seorap.openSwitcher(); __seorap.searchSwitcher(${JSON.stringify(en ? 're' : '메')});`,
  );
  await sleep(400);
  await shot('06-switcher');
  await js(
    `__seorap.closeAllModals(); __seorap.openDetail(__seorap.items().find(i => i.type === 'image').id);`,
  );
  await sleep(600);
  await shot('07-detail');
  const img = store.items.find((i) => i.type === 'image');
  const thumbPath = img ? store.absThumb(img) : null;
  showToast({
    kind: 'ok',
    text: en ? 'Saved · image 1600×900' : '저장됨 · 이미지 1600×900',
    thumb: thumbPath
      ? nativeImage.createFromPath(thumbPath).resize({ height: 56 }).toDataURL()
      : null,
    duration: 5000,
  });
  await sleep(700);
  fs.writeFileSync(
    path.join(out, '08-toast.png'),
    (await toastWin.webContents.capturePage()).toPNG(),
  );
  console.log('shot 08-toast');
  app.exit(0);
}

/** 찍는 날의 달과 주를 기준으로 채워서, 언제 다시 찍어도 화면이 비지 않는다. */
function seedPlans(
  planner: DebugContext['planner'],
  store: DebugContext['store'],
  en: boolean,
): void {
  const today = dayOf(new Date());
  const first = `${today.slice(0, 8)}01`;
  const sunday = sundayOf(today);
  const event = (
    title: string,
    date: number,
    days: number,
    color: Seorap.PlanColor,
    time?: [string, string],
  ): void => {
    const start = addDays(first, date - 1);
    planner.saveEvent({
      title,
      start,
      end: addDays(start, days - 1),
      allDay: !time,
      startTime: time?.[0] ?? '09:00',
      endTime: time?.[1] ?? '10:00',
      alarm: null,
      color,
      link: null,
    });
  };
  event(en ? 'Sprint plan' : '스프린트 계획', 2, 1, 'blue', ['10:00', '11:00']);
  event(en ? 'Dentist' : '치과', 4, 1, 'pink', ['15:30', '16:30']);
  event(en ? 'Trip to Jeju' : '제주 여행', 11, 4, 'green');
  event(en ? 'Team dinner' : '팀 회식', 17, 1, 'yellow', ['18:30', '20:30']);
  event(en ? 'Release week' : '배포 주간', 21, 3, 'blue');
  event(en ? 'Design review' : '디자인 리뷰', 22, 1, 'pink', [
    '14:00',
    '15:00',
  ]);
  event(en ? 'Family dinner' : '가족 저녁', 26, 1, 'yellow', [
    '18:00',
    '20:00',
  ]);

  // 주간 리포트를 부탁받은 회의 메모
  const note = store.items.find((i) => i.text?.includes('9/2'))?.id ?? null;
  /** weekday 는 이번 주의 요일(일요일이 0), null 이면 날짜 미정. 지난 날의 할 일은 대부분 끝낸 것으로 둔다. */
  const task = (
    title: string,
    weekday: number | null,
    link: string | null = null,
    late = false,
  ): void => {
    const day = weekday === null ? null : addDays(sunday, weekday);
    const saved = planner.saveTask({ title, day, link });
    if (saved && day && day < today && !late)
      planner.saveTask({ id: saved.id, done: true });
  };
  task(en ? 'Plan the week' : '이번 주 계획 세우기', 0);
  task(en ? 'Write release notes' : '배포 공지 쓰기', 1);
  task(en ? 'Back up nginx config' : 'nginx 설정 백업', 1);
  task(en ? 'Weekly report draft' : '주간 리포트 초안', 2, note);
  task(en ? 'Review pull requests' : 'PR 리뷰', 3);
  task(en ? 'Send the invoice' : '세금계산서 보내기', 3);
  task(en ? 'Call the bank' : '은행 전화', 4, null, true);
  task(en ? 'Tidy up the board' : '보드 정리', 5);
  task(en ? 'Buy groceries' : '장보기', 6);
  task(en ? 'Water the plants' : '화분 물 주기', 6);
  task(en ? 'Renew passport' : '여권 갱신', null);
  task(en ? 'Sort out photos' : '사진 정리', null);
}

/** 마크다운 화면에 넣을 예시 폴더와 파일을 만들고 그 경로를 돌려준다. */
function seedDocs(out: string, en: boolean): string[] {
  const root = path.join(out, 'docs-seed');
  const write = (name: string, lines: string[]): string => {
    const file = path.join(root, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, lines.join('\n'));
    return file;
  };
  const code = [
    '```ts',
    'export async function deploy(host: string): Promise<void> {',
    en ? '  // one server at a time' : '  // 한 대씩',
    "  await run('systemctl restart app', { host });",
    '}',
    '```',
  ];
  const main = en
    ? write('guide/1. Deploy.md', [
        '# Deploy guide',
        '',
        'Servers go out **one at a time**. If something looks wrong, see [Rollback](2.%20Rollback.md).',
        '',
        '- [x] Back up the nginx config',
        '- [x] Check the migration order',
        '- [ ] Tell the team',
        '',
        '| Stage | Address | Servers |',
        '|---|---|--:|',
        '| Production | `app.example.com` | 4 |',
        '| Staging | `staging.example.com` | 1 |',
        '',
        ...code,
        '',
        '> No deploys on Friday afternoons.',
      ])
    : write('guide/1. 배포.md', [
        '# 배포 안내',
        '',
        '서버는 **한 대씩** 올립니다. 이상하면 [되돌리기](2.%20되돌리기.md)를 봅니다.',
        '',
        '- [x] nginx 설정 백업',
        '- [x] 마이그레이션 순서 확인',
        '- [ ] 팀에 공지',
        '',
        '| 환경 | 주소 | 대수 |',
        '|---|---|--:|',
        '| 운영 | `app.example.com` | 4 |',
        '| 개발 | `staging.example.com` | 1 |',
        '',
        ...code,
        '',
        '> 금요일 오후에는 배포하지 않습니다.',
      ]);
  for (const n of en
    ? ['2. Rollback', '3. Monitoring', '4. FAQ']
    : ['2. 되돌리기', '3. 모니터링', '4. 자주 묻는 질문'])
    write(`guide/${n}.md`, [`# ${n}`]);
  return [path.dirname(main)];
}
