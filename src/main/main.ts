import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  app,
  BrowserWindow,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  type MenuItemConstructorOptions,
  nativeImage,
  net,
  powerMonitor,
  protocol,
  screen,
  shell,
  Tray,
} from 'electron';
import { dayOf, eventStart, isBar } from '../shared/plan';
import { tightenMarkdown } from '../shared/tight-markdown';
import * as cb from './clipboard';
import { docFromArgv, isDoc } from './doc-path';
import { DOC_SCHEME, Docs, openInEditor, programFrom } from './docs';
import { currentLanguage, setLanguage, t } from './i18n';
import { Planner } from './planner';
import { type Pending, Reminders } from './reminders';
import { resolveScrapPath } from './scrap-url';
import { Settings } from './settings';
import { type ChangeEvent, Store } from './store';
import { checkForUpdate } from './update';
import { createEngine, UpdateFlow } from './updater';
import { checkStrength, generatePassword, Vault, VaultError } from './vault';

// out/main 기준. 개발 중에는 저장소의 assets/, 패키지에서는 app.asar 안의 assets/ (electron-builder files 참고).
const ASSETS = path.join(__dirname, '..', '..', 'assets');
const ICON_ICO = path.join(ASSETS, 'icon.ico');
const ICON_PNG = path.join(ASSETS, 'icon.png');
const START_HIDDEN = process.argv.includes('--hidden');

/** 개발용 디버그 스크립트가 받는 컨텍스트 (scripts/*.ts 참고) */
export interface DebugContext {
  app: typeof app;
  win: BrowserWindow;
  store: Store;
  vault: Vault;
  showToast: (p: Seorap.ToastPayload) => void;
  toastWin: BrowserWindow;
  planner: Planner;
  reminders: Reminders;
  reminderWin: () => BrowserWindow | null;
}
type DebugScript = (ctx: DebugContext) => Promise<void>;

// 개발/테스트용: 사용자 설정 폴더를 분리할 수 있다.
const userDataOverride = process.env['SEORAP_USER_DATA'];
if (userDataOverride) app.setPath('userData', userDataOverride);

let settings: Settings;
let store: Store;
let vault: Vault;
let planner: Planner;
let reminders: Reminders;
let watcher: cb.ClipboardWatcher;
let tray: Tray | null = null;
let win: BrowserWindow | null = null;
let toastWin: BrowserWindow | null = null;
let reminderWin: BrowserWindow | null = null;
let reminderCards: Seorap.ReminderCard[] = [];
let toastTimer: NodeJS.Timeout | null = null;
let autoLockTimer: NodeJS.Timeout | null = null;
let clipboardClearTimer: NodeJS.Timeout | null = null;
let quitting = false;
let tidied = false;
/** 금고에서 복사해 아직 클립보드에 있을 값 */
let copiedSecret: string | null = null;
let shortcutErrors: Partial<Record<Seorap.ShortcutKey, string>> = {};
let updates: UpdateFlow | null = null;
let docs: Docs | null = null;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}
function errMsg(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

// ---------- 단일 인스턴스 ----------
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv, cwd) => {
    // 탐색기에서 .md 를 열면 문서 화면으로 간다.
    const file = docFromArgv(argv, cwd);
    if (file) showDoc(file);
    showWindow();
  });
}

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'scrap',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
    },
  },
  { scheme: DOC_SCHEME, privileges: { standard: true, secure: true } },
]);

// 이름이 Scrapbox 였던 시절의 설정·데이터 폴더가 있으면 한 번만 옮겨온다.
function migrateLegacyUserData(): void {
  if (userDataOverride) return;
  const oldDir = path.join(app.getPath('appData'), 'scrapbox');
  const newDir = app.getPath('userData');
  if (
    !fs.existsSync(path.join(oldDir, 'settings.json')) ||
    fs.existsSync(path.join(newDir, 'settings.json'))
  )
    return;
  try {
    fs.mkdirSync(newDir, { recursive: true });
    for (const name of ['settings.json', 'data']) {
      const src = path.join(oldDir, name);
      if (fs.existsSync(src)) fs.renameSync(src, path.join(newDir, name));
    }
  } catch (err) {
    console.error('legacy migration failed', err);
  }
}

void app.whenReady().then(() => {
  migrateLegacyUserData();
  settings = new Settings(path.join(app.getPath('userData'), 'settings.json'));
  setLanguage(settings.data.language, app.getLocale());
  if (!settings.data.installedAt) settings.set({ installedAt: Date.now() });
  const dataDir =
    process.env['SEORAP_DATA_DIR'] ??
    settings.data.dataDir ??
    path.join(app.getPath('userData'), 'data');
  try {
    store = new Store(dataDir);
    planner = new Planner(path.join(store.dir, 'planner.json'));
  } catch (err) {
    // 목록을 못 읽은 채로 계속하면 빈 서랍으로 덮어쓰게 된다.
    dialog.showErrorBox(
      t('app.name'),
      t('main.open_failed', { dir: dataDir, e: errMsg(err) }),
    );
    app.exit(1);
    return;
  }
  store.onChange(broadcastChange);
  vault = new Vault(path.join(store.dir, 'vault.json'));
  vault.onLock(onVaultLocked);

  updates = new UpdateFlow(createEngine(), onUpdateChanged);
  docs = new Docs({
    send: (state) => send('docs:changed', state),
    saved: () => settings.data.docs,
    save: (patch) => settings.set({ docs: patch }),
  });
  registerProtocol();
  // 꺼져 있던 서랍을 .md 로 켰으면 문서 화면으로 시작한다. 화면은 lastMode 를 읽어 연다.
  const doc = docFromArgv(process.argv, process.cwd());
  if (doc) {
    settings.set({ lastMode: 'docs' });
    void docs.open(doc);
  }
  const mainWin = createWindow();
  toastWin = createToast();
  createTray();
  registerShortcuts();
  applyAutoStart();

  watcher = new cb.ClipboardWatcher(() => void quickSave('auto'));
  if (settings.data.autoCollect) void watcher.start();

  powerMonitor.on('lock-screen', () => lockSoon('screen-lock'));
  powerMonitor.on('suspend', () => vault.lock('suspend'));

  reminders = new Reminders(planner, showReminders);
  reminders.check();
  powerMonitor.on('resume', reminders.check);

  void runCleanup();
  setInterval(() => void runCleanup(), 60 * 60 * 1000);

  // 새 버전 확인: 시작 직후 한 번, 이후 6시간마다. 개발 모드에서는 자동 확인하지 않는다.
  if (app.isPackaged) {
    setTimeout(() => void autoCheckUpdate(), 8000);
    setInterval(() => void autoCheckUpdate(), 6 * 60 * 60 * 1000);
  }

  if (!START_HIDDEN || doc) showWindow();

  const debugScript = process.env['SEORAP_DEBUG_SCRIPT'];
  if (debugScript) {
    mainWin.webContents.on('console-message', (e) => {
      console.log(
        `[renderer:${e.level}] ${e.message} (${path.basename(e.sourceId)}:${e.lineNumber})`,
      );
    });
    mainWin.webContents.once('did-finish-load', () => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mod: unknown = require(debugScript);
      const fn =
        isRecord(mod) && typeof mod['default'] === 'function'
          ? mod['default']
          : mod;
      if (typeof fn !== 'function') {
        console.error('debug script must export a function');
        app.exit(1);
        return;
      }
      const run = fn as DebugScript;
      const toast = toastWin;
      if (!toast) return;
      run({
        app,
        win: mainWin,
        store,
        vault,
        showToast,
        toastWin: toast,
        planner,
        reminders,
        reminderWin: () => reminderWin,
      }).catch((err: unknown) => {
        console.error(err);
        app.exit(1);
      });
    });
  }
});

app.on('window-all-closed', () => {
  /* 트레이 상주: 창이 닫혀도 종료하지 않는다 */
});
app.on('before-quit', (e) => {
  quitting = true;
  // 금고가 열려 있거나 복사한 비밀번호가 클립보드에 있으면, 뒷정리를 하고 나서 다시 종료한다.
  if (!tidied && (vault.unlocked || copiedSecret !== null)) {
    e.preventDefault();
    tidied = true;
    send('app:flush', undefined);
    void Promise.all([clearCopiedSecret(), delay(FLUSH_MS)]).finally(() =>
      app.quit(),
    );
    return;
  }
  vault.lock('quit');
  store.flush();
  try {
    reminders.stop();
  } catch (err) {
    console.error('reminder save failed', err);
  }
  watcher.stop();
  globalShortcut.unregisterAll();
});
// 창이 닫히면서 화면이 마지막 메모와 미뤄 둔 삭제를 보내온다. before-quit 의 저장은 그보다 먼저라,
// 여기서 한 번 더 저장하지 않으면 파일은 바뀌었는데 목록에는 옛 내용이 남는다.
app.on('will-quit', () => store.flush());
// 저장이 모두 끝난 맨 마지막. 업데이트를 눌러 끄는 것이면 여기서 설치를 시작한다.
app.on('quit', () => updates?.onQuit());

// ---------- 창 ----------
function createWindow(): BrowserWindow {
  const bounds = settings.data.windowBounds;
  const w = new BrowserWindow({
    width: bounds?.width ?? 1120,
    height: bounds?.height ?? 740,
    x: bounds?.x,
    y: bounds?.y,
    minWidth: 720,
    minHeight: 480,
    show: false,
    backgroundColor: '#111114',
    title: t('app.name'),
    icon: fs.existsSync(ICON_ICO) ? ICON_ICO : undefined,
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#111114', symbolColor: '#c9c9cf', height: 44 },
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
      backgroundThrottling: false, // 창이 가려져도 자동 저장 타이머가 밀리지 않게
    },
  });
  win = w;
  void loadRenderer(w, 'index.html');
  w.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    saveBounds();
    w.hide();
  });
  w.on('hide', () => {
    send('app:flush', undefined);
    if (settings.data.vault.lockOnHide) lockSoon('hide');
  });
  w.on('resize', debounce(saveBounds, 500));
  w.on('move', debounce(saveBounds, 500));
  w.webContents.on('will-navigate', (e) => e.preventDefault());
  w.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  return w;
}

/** 렌더러 페이지를 연다. `electron-vite dev` 로 띄웠을 때는 HMR 개발 서버에서, 그 외에는 out/renderer 에서. */
function loadRenderer(w: BrowserWindow, page: string): Promise<void> {
  const devUrl = process.env['ELECTRON_RENDERER_URL'];
  if (!app.isPackaged && devUrl) return w.loadURL(`${devUrl}/${page}`);
  return w.loadFile(path.join(__dirname, '..', 'renderer', page));
}

function saveBounds(): void {
  if (!win || win.isDestroyed() || win.isMinimized() || !win.isVisible())
    return;
  settings.set({ windowBounds: win.getBounds() });
}

function showWindow(): void {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  send('window:shown', undefined);
}

function toggleWindow(): void {
  if (!win) return;
  if (win.isVisible() && win.isFocused()) win.hide();
  else showWindow();
}

function send<E extends keyof Seorap.Events>(
  channel: E,
  payload: Seorap.Events[E],
): void {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function sendUi(action: Seorap.UiActionName, ids?: string[]): void {
  send('ui:action', ids ? { action, ids } : { action });
}

// ---------- 토스트 ----------
function createToast(): BrowserWindow {
  const t = new BrowserWindow({
    width: 340,
    height: 84,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: false,
    resizable: false,
    movable: false,
    show: false,
    hasShadow: false,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'toast.js'),
      contextIsolation: true,
    },
  });
  t.setAlwaysOnTop(true, 'screen-saver');
  t.setIgnoreMouseEvents(true);
  void loadRenderer(t, 'toast/toast.html');
  return t;
}

function showToast(payload: Seorap.ToastPayload): void {
  const t = toastWin;
  if (!t || t.isDestroyed()) return;
  if (!settings.data.toast && payload.kind !== 'warn') return;
  const wa = screen.getPrimaryDisplay().workArea;
  const [w, h] = t.getSize();
  t.setPosition(
    wa.x + wa.width - (w ?? 340) - 16,
    wa.y + wa.height - (h ?? 84) - 16 - reminderHeight(),
  );
  t.webContents.send('toast', payload);
  t.showInactive();
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    t.webContents.send('toast:hide');
    setTimeout(() => {
      if (!t.isDestroyed()) t.hide();
    }, 220);
  }, payload.duration ?? 2200);
}

// ---------- 일정 알림 ----------
// 저장 토스트와 달리 버튼을 눌러야 하고, 확인할 때까지 떠 있다. 자주 뜨지 않으니 필요할 때만 만들고 닫는다.
const REMINDER_W = 330;

function reminderHeight(): number {
  return reminderWin?.isVisible() ? (reminderWin.getSize()[1] ?? 0) : 0;
}

function planWhen(start: Date, allDay: boolean, end?: Date): string {
  const lang = currentLanguage() === 'ko' ? 'ko-KR' : 'en-US';
  const fmt = new Intl.DateTimeFormat(lang, {
    month: 'short',
    day: 'numeric',
    weekday: 'short',
    ...(allDay
      ? {}
      : { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' as const }),
  });
  return end ? fmt.formatRange(start, end) : fmt.format(start);
}

/** 알림 카드 한 줄. 그 사이 지워진 항목이면 null. */
function reminderLine(
  p: Pending,
): { head: string; title: string; sub: string } | null {
  const now = Date.now();
  const e = p.kind === 'event' ? planner.event(p.id) : undefined;
  if (e) {
    const start = eventStart(e);
    const min = Math.round((start - now) / 60_000);
    const oneDay = !isBar(e) || e.start === e.end;
    const end = new Date(
      e.allDay ? `${e.end}T00:00:00` : `${e.end}T${e.endTime}:00`,
    );
    const head = e.allDay
      ? e.start > dayOf(new Date(now))
        ? t('remind.tomorrow_event')
        : t('remind.today_event')
      : min < 0
        ? t('remind.started')
        : min === 0
          ? t('remind.now')
          : min < 60
            ? t('remind.in_min', { n: min })
            : min < 1440
              ? t('remind.in_hour', { n: Math.round(min / 60) })
              : t('remind.tomorrow');
    return {
      head,
      title: e.title,
      sub:
        e.allDay && oneDay
          ? planWhen(new Date(start), true)
          : planWhen(new Date(start), e.allDay, end),
    };
  }
  const task = p.kind === 'task' ? planner.task(p.id) : undefined;
  if (!task?.day || task.done) return null;
  return {
    head: t('remind.task'),
    title: task.title,
    sub: planWhen(
      new Date(`${task.day}T${task.alarm ?? '00:00'}:00`),
      task.alarm === null,
    ),
  };
}

/** 놓친 알림이 여러 개면 카드 하나로 묶는다. 며칠 만에 켰을 때 화면을 덮지 않게 한다. */
function showReminders(list: Pending[]): void {
  const rows = list.flatMap((p) => {
    const line = reminderLine(p);
    return line ? [{ p, line }] : [];
  });
  const snooze = { action: 'snooze', label: t('remind.snooze') } as const;
  const open = { action: 'open', label: t('common.open') } as const;
  const ok = { action: 'ok', label: t('common.ok') } as const;
  const missed = rows.filter((r) => r.p.missed);
  const single = missed.length > 1 ? rows.filter((r) => !r.p.missed) : rows;
  const cards: Seorap.ReminderCard[] = single.map(({ p, line }) => ({
    key: p.key,
    head: p.missed ? t('remind.missed') : line.head,
    missed: p.missed,
    lines: [{ title: line.title, sub: line.sub }],
    buttons: [snooze, open, ok],
  }));
  if (missed.length > 1) {
    const shown = missed.slice(-5);
    cards.unshift({
      key: missed.map((r) => r.p.key).join(' '),
      head: t('remind.missed_n', { n: missed.length }),
      missed: true,
      lines: shown.map(({ line }) => ({ title: line.title, sub: line.sub })),
      buttons: [open, ok],
    });
  }
  const isNew = cards.some((c) => !reminderCards.some((o) => o.key === c.key));
  // 1분마다 다시 불린다. 바뀐 것이 없으면 버튼을 다시 그리지 않는다.
  if (JSON.stringify(cards) === JSON.stringify(reminderCards)) return;
  reminderCards = cards;
  if (!cards.length) {
    reminderWin?.destroy();
    reminderWin = null;
    return;
  }
  if (isNew) shell.beep();
  if (reminderWin) reminderWin.webContents.send('reminder', cards);
  else reminderWin = createReminder();
}

function createReminder(): BrowserWindow {
  const w = new BrowserWindow({
    width: REMINDER_W,
    height: 140,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: false, // 버튼은 눌리지만 쓰고 있던 창의 포커스는 뺏지 않는다
    resizable: false,
    movable: false,
    show: false,
    hasShadow: false,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'reminder.js'),
      contextIsolation: true,
    },
  });
  w.setAlwaysOnTop(true, 'screen-saver');
  w.webContents.once('did-finish-load', () =>
    w.webContents.send('reminder', reminderCards),
  );
  void loadRenderer(w, 'reminder/reminder.html');
  return w;
}

ipcMain.on('reminder:resize', (e, raw: unknown) => {
  const w = reminderWin;
  if (!w || e.sender !== w.webContents || typeof raw !== 'number') return;
  const wa = screen.getPrimaryDisplay().workArea;
  const height = Math.min(Math.max(Math.ceil(raw), 60), wa.height - 16);
  w.setBounds({
    x: wa.x + wa.width - REMINDER_W - 8,
    y: wa.y + wa.height - height - 8,
    width: REMINDER_W,
    height,
  });
  w.showInactive();
});

ipcMain.on('reminder:act', (e, key: unknown, action: unknown) => {
  if (e.sender !== reminderWin?.webContents || typeof key !== 'string') return;
  const keys = key.split(' ');
  if (action === 'snooze') {
    try {
      reminders.snooze(keys);
    } catch (err) {
      // 미루기를 저장하지 못했으면 카드를 그대로 둔다. 닫아 버리면 알림이 사라진다.
      console.error('snooze failed', err);
    }
    return;
  }
  reminders.dismiss(keys);
  if (action !== 'open') return;
  showWindow();
  const [kind, id] = (keys[0] ?? '').split(':');
  send('planner:open', {
    kind: kind === 'task' ? 'task' : 'event',
    ...(keys.length === 1 && id ? { id } : {}),
  });
});

// ---------- 트레이 ----------
function createTray(): void {
  const iconPath = fs.existsSync(ICON_ICO) ? ICON_ICO : ICON_PNG;
  const img = fs.existsSync(iconPath)
    ? nativeImage.createFromPath(iconPath)
    : nativeImage.createEmpty();
  tray = new Tray(img);
  tray.setToolTip(t('app.name'));
  tray.on('click', () => toggleWindow());
  refreshTrayMenu();
}

function updateMenuItems(): MenuItemConstructorOptions[] {
  const u = updates?.get();
  if (!u) return [];
  const v = u.info.version;
  return [
    {
      label:
        u.phase === 'downloading'
          ? t('tray.update_downloading', { v })
          : u.phase === 'ready'
            ? t('tray.update_ready', { v })
            : t('tray.update', { v }),
      enabled: u.phase !== 'downloading',
      click: () => advanceUpdate(),
    },
  ];
}

function refreshTrayMenu(): void {
  if (!tray) return;
  const s = settings.data;
  const items: MenuItemConstructorOptions[] = [
    { label: t('tray.open'), click: () => showWindow() },
    {
      label: t('tray.quick_save', {
        key: s.shortcuts.quickSave || t('tray.no_shortcut'),
      }),
      click: () => void quickSave('shortcut'),
    },
    {
      label: t('tray.new_note', {
        key: s.shortcuts.newNote || t('tray.no_shortcut'),
      }),
      click: () => newNoteFromShortcut(),
    },
    { type: 'separator' },
    {
      label: t('tray.auto_collect'),
      type: 'checkbox',
      checked: s.autoCollect,
      click: (mi) => applySettings({ autoCollect: mi.checked }),
    },
    {
      label: t('tray.lock_vault'),
      enabled: vault.unlocked,
      click: () => vault.lock('manual'),
    },
    { type: 'separator' },
    ...updateMenuItems(),
    {
      label: t('tray.settings'),
      click: () => {
        showWindow();
        sendUi('settings');
      },
    },
    { label: t('tray.open_dir'), click: () => void shell.openPath(store.dir) },
    { type: 'separator' },
    { label: t('tray.quit'), click: () => app.quit() },
  ];
  tray.setContextMenu(Menu.buildFromTemplate(items));
}

// ---------- 전역 단축키 ----------
function registerShortcuts(): Partial<Record<Seorap.ShortcutKey, string>> {
  globalShortcut.unregisterAll();
  shortcutErrors = {};
  const map: Record<Seorap.ShortcutKey, () => void> = {
    toggle: () => toggleWindow(),
    quickSave: () => void quickSave('shortcut'),
    newNote: () => newNoteFromShortcut(),
  };
  for (const key of Object.keys(map) as Seorap.ShortcutKey[]) {
    const acc = settings.data.shortcuts[key];
    if (!acc) continue;
    let ok = false;
    try {
      ok = globalShortcut.register(acc, map[key]);
    } catch {
      ok = false;
    }
    if (!ok) shortcutErrors[key] = t('main.shortcut_failed', { acc });
  }
  return shortcutErrors;
}

function newNoteFromShortcut(): void {
  showWindow();
  sendUi('newNote');
}

function applyAutoStart(): void {
  if (!app.isPackaged) return; // 개발 모드에서는 electron.exe 가 등록되므로 건너뛴다
  app.setLoginItemSettings({
    openAtLogin: settings.data.autoStart,
    path: process.execPath,
    args: ['--hidden'],
  });
}

function applySettings(
  patch: Seorap.SettingsPatch,
): Seorap.SettingsApplyResult {
  const before = settings.get();
  const after = settings.set(patch);
  if (JSON.stringify(before.shortcuts) !== JSON.stringify(after.shortcuts))
    registerShortcuts();
  if (before.autoCollect !== after.autoCollect) {
    if (after.autoCollect) void watcher.start();
    else watcher.stop();
  }
  if (before.autoStart !== after.autoStart) applyAutoStart();
  if (before.language !== after.language) {
    setLanguage(after.language, app.getLocale());
    registerShortcuts(); // 등록 실패 문구를 새 언어로
    tray?.setToolTip(t('app.name'));
    win?.setTitle(t('app.name'));
  }
  if (JSON.stringify(before.vault) !== JSON.stringify(after.vault)) {
    applyContentProtection();
    if (vault.unlocked) resetAutoLock();
  }
  refreshTrayMenu();
  send('settings:changed', after);
  return { settings: after, shortcutErrors };
}

// ---------- 새 버전 확인 ----------
async function runUpdateCheck(): Promise<Seorap.UpdateCheckResult> {
  try {
    const info = await checkForUpdate(app.getVersion());
    settings.set({ updates: { lastCheckedAt: Date.now() } });
    if (!info) return { status: 'latest' };
    updates?.found(info);
    return { status: 'update', info };
  } catch (err) {
    return { status: 'error', error: errMsg(err) };
  }
}

let shownPhase: Seorap.UpdatePhase | null = null;
function onUpdateChanged(s: Seorap.UpdateState): void {
  send('update:changed', s);
  // 진행률이 바뀔 때마다 트레이 메뉴를 새로 만들지는 않는다.
  if (s.phase === shownPhase) return;
  shownPhase = s.phase;
  refreshTrayMenu();
  if (s.phase === 'ready') notify(t('flash.update_ready'));
  if (s.phase === 'failed') notify(t('flash.update_failed'));
}

/** 창이 보이면 창 안에, 트레이에서 눌렀으면 우하단에 알린다. */
function notify(text: string): void {
  if (win?.isVisible()) send('ui:flash', { text });
  else showToast({ kind: 'info', text });
}

function advanceUpdate(): void {
  const u = updates?.get();
  if (!u) return;
  if (!u.inApp) void shell.openExternal(u.info.url);
  else if (updates?.prepareInstall()) app.quit();
  else void updates?.download();
}

async function autoCheckUpdate(): Promise<void> {
  if (!settings.data.updates.check) return;
  await runUpdateCheck();
}

// ---------- 클립보드 저장 ----------
async function quickSave(source: string): Promise<Seorap.Item | null> {
  try {
    const res = await captureClipboard(source);
    if (!res) {
      if (source !== 'auto')
        showToast({ kind: 'warn', text: t('flash.clipboard_empty') });
      return null;
    }
    if (res.duplicate) {
      if (source !== 'auto')
        showToast({
          kind: 'info',
          text: t('flash.already_saved'),
          thumb: thumbDataUrl(res.item),
        });
      return res.item;
    }
    showToast({
      kind: 'ok',
      text: t('toast.saved', { what: describe(res.item) }),
      thumb: thumbDataUrl(res.item),
    });
    return res.item;
  } catch (err) {
    console.error(err);
    showToast({
      kind: 'warn',
      text: t('toast.save_failed', { e: errMsg(err) }),
    });
    return null;
  }
}

async function captureClipboard(
  source: string,
): Promise<{ duplicate: boolean; item: Seorap.Item } | null> {
  const c = await cb.readClipboard();
  const files = c.files.filter((p) => {
    try {
      return fs.statSync(p).isFile();
    } catch {
      return false;
    }
  });
  if (files.length) {
    let last: { duplicate: boolean; item: Seorap.Item } | null = null;
    for (const p of files) last = await store.addFile(p, { source });
    return last;
  }
  if (c.image) return store.addImage(c.image, { source });
  if (c.text.trim()) {
    const res = await store.addText(c.text, { source });
    if (res?.item.type === 'link' && !res.duplicate)
      void fetchLinkTitle(res.item);
    return res;
  }
  return null;
}

function describe(item: Seorap.Item): string {
  switch (item.type) {
    case 'image':
      return item.width
        ? t('toast.image_wh', { w: item.width, h: item.height ?? '?' })
        : t('toast.image');
    case 'link':
      return t('toast.link');
    case 'file':
      return item.title || t('toast.file');
    case 'text':
      return t('toast.text', {
        t: (item.text ?? '').trim().slice(0, 24).replace(/\n/g, ' '),
      });
  }
}

function thumbDataUrl(item: Seorap.Item): string | null {
  const p = store.absThumb(item);
  if (!p || !fs.existsSync(p)) return null;
  try {
    return nativeImage.createFromPath(p).resize({ height: 56 }).toDataURL();
  } catch {
    return null;
  }
}

// ---------- 링크 제목 (best effort) ----------
async function fetchLinkTitle(item: Seorap.Item): Promise<void> {
  if (!item.url) return;
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 7000);
    const res = await net.fetch(item.url, {
      signal: ctrl.signal,
      headers: {
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Seorap/1.0',
        accept: 'text/html,*/*',
      },
    });
    clearTimeout(t);
    const ct = res.headers.get('content-type') ?? '';
    if (!ct.includes('text/html')) return;
    const html = (await res.text()).slice(0, 300000);
    const og =
      /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i.exec(
        html,
      ) ??
      /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i.exec(
        html,
      );
    const t2 = /<title[^>]*>([^<]+)<\/title>/i.exec(html);
    const title = decodeEntities(og?.[1] ?? t2?.[1] ?? '').trim();
    if (title) store.update(item.id, { linkTitle: title.slice(0, 200) });
  } catch {
    /* URL 만 보여줘도 충분하다 */
  }
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  '#39': "'",
  apos: "'",
  nbsp: ' ',
};

function decodeEntities(s: string): string {
  return s.replace(
    /&(#x?[0-9a-f]+|amp|lt|gt|quot|#39|apos|nbsp);/gi,
    (m: string, e: string) => {
      const named = ENTITIES[e.toLowerCase()];
      if (named) return named;
      const n =
        e[1] === 'x' || e[1] === 'X'
          ? parseInt(e.slice(2), 16)
          : parseInt(e.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    },
  );
}

// ---------- 항목 → 클립보드 ----------
async function copyItem(id: string): Promise<boolean> {
  const item = store.get(id);
  const fp = store.absPath(item);
  if (!item || !fp) return false;
  return watcher.own(() => writeItem(item, fp));
}

async function writeItem(item: Seorap.Item, fp: string): Promise<boolean> {
  try {
    if (item.type === 'text' || item.type === 'link') {
      const text = store.readFullText(item);
      const rich = item.note && (item.md ?? settings.data.notes.wysiwyg);
      await cb.writeText(rich ? tightenMarkdown(text) : text);
      return true;
    }
    if (item.type === 'image') {
      const img = nativeImage.createFromPath(fp);
      if (!img.isEmpty()) {
        await cb.writeImage(img);
        return true;
      }
    }
    // 일반 파일(및 gif/webp 등 디코드 안 되는 이미지)은 탐색기에 붙일 수 있게 파일 자체를 올린다.
    await cb.writeFiles([fp]);
    return true;
  } catch (err) {
    console.error('copyItem failed', err);
    return false;
  }
}

// ---------- 금고 ----------
/** 화면이 미뤄 둔 저장을 보내올 시간 */
const FLUSH_MS = 250;
const delay = (ms: number): Promise<void> =>
  new Promise((r) => setTimeout(r, ms));

/** 방금 친 글이 저장될 틈을 주고 잠근다. 바로 잠그면 자동 저장 전에 친 글이 버려진다. */
function lockSoon(reason: string): void {
  if (!vault.unlocked) return;
  send('app:flush', undefined);
  setTimeout(() => vault.lock(reason), FLUSH_MS);
}

/** 복사한 비밀번호가 그대로 있으면 클립보드를 비운다. 그 사이 다른 것을 복사했으면 건드리지 않는다. */
async function clearCopiedSecret(): Promise<void> {
  const value = copiedSecret;
  copiedSecret = null;
  if (clipboardClearTimer) clearTimeout(clipboardClearTimer);
  clipboardClearTimer = null;
  if (value !== null && (await cb.readText()) === value) cb.clear();
}

function resetAutoLock(): void {
  if (autoLockTimer) clearTimeout(autoLockTimer);
  autoLockTimer = null;
  const min = settings.data.vault.autoLockMinutes;
  if (vault.unlocked && min > 0)
    autoLockTimer = setTimeout(() => vault.lock('timeout'), min * 60 * 1000);
}

function onVaultLocked(reason: string): void {
  if (autoLockTimer) clearTimeout(autoLockTimer);
  autoLockTimer = null;
  applyContentProtection();
  refreshTrayMenu();
  send('vault:locked', { reason });
}

function applyContentProtection(): void {
  if (!win || win.isDestroyed()) return;
  win.setContentProtection(
    vault.unlocked && settings.data.vault.contentProtection,
  );
}

function vaultCall<T>(fn: () => T): Seorap.VaultResult<T> {
  try {
    const result = fn();
    resetAutoLock();
    return { ok: true, result };
  } catch (err) {
    return {
      ok: false,
      error: errMsg(err),
      waitMs: err instanceof VaultError ? err.waitMs : 0,
    };
  }
}

async function copySecret(
  id: string,
  field: 'password' | 'username',
): Promise<boolean> {
  const entry = vault.list().find((e) => e.id === id);
  if (!entry) return false;
  const value =
    field === 'password' ? (vault.getSecret(id) ?? '') : entry.username;
  if (!value) return false;
  const sec = Math.max(5, settings.data.vault.clipboardClearSeconds || 30);
  await watcher.own(() => cb.writeText(value));
  copiedSecret = value;
  if (clipboardClearTimer) clearTimeout(clipboardClearTimer);
  clipboardClearTimer = setTimeout(() => void clearCopiedSecret(), sec * 1000);
  if (field === 'password')
    showToast({ kind: 'info', text: t('toast.password_copied', { sec }) });
  return true;
}

// ---------- 커스텀 프로토콜 ----------
function registerProtocol(): void {
  protocol.handle('scrap', (req) => {
    // 어떤 주소가 허용되는지는 scrap-url.ts 가 정한다 (단위 테스트가 그쪽을 훑는다).
    const abs = resolveScrapPath(store.dir, req.url);
    if (!abs || !fs.existsSync(abs)) {
      return new Response('not found', { status: 404 });
    }
    return net.fetch(pathToFileURL(abs).toString());
  });
  if (docs) protocol.handle(DOC_SCHEME, docs.image);
}

function serialize(item: Seorap.Item): Seorap.ClientItem {
  return {
    ...item,
    thumbUrl: item.thumb ? `scrap://${item.thumb}` : null,
    fileUrl: item.file ? `scrap://${item.file}` : null,
  };
}

function wrap(
  res: { duplicate: boolean; item: Seorap.Item } | null,
): Seorap.AddResult | null {
  return res ? { duplicate: res.duplicate, item: serialize(res.item) } : null;
}

function broadcastChange(evt: ChangeEvent): void {
  switch (evt.type) {
    case 'add':
      send('items:changed', { type: 'add', item: serialize(evt.item) });
      break;
    case 'update':
      send('items:changed', { type: 'update', item: serialize(evt.item) });
      break;
    case 'remove':
      send('items:changed', { type: 'remove', ids: evt.ids });
      break;
  }
}

async function runCleanup(force = false, days?: number): Promise<number> {
  const c = settings.data.cleanup;
  const d = days ?? c.days;
  if (!force && !c.enabled) return 0;
  if (!(d > 0)) return 0;
  return store.cleanup(d, planner.linkedIds());
}

// ---------- 컨텍스트 메뉴 ----------
/** inNote 는 메모 본문 속 그림. 여기서 지우면 메모에 깨진 그림이 남으므로 복사와 열기만 둔다. */
function showContextMenu(ids: string[], inNote = false): void {
  const items = ids
    .map((id) => store.get(id))
    .filter((i): i is Seorap.Item => i !== null);
  if (!items.length || !win) return;
  const one = items.length === 1 ? items[0] : undefined;
  const sendAction = (action: Seorap.UiActionName): void => sendUi(action, ids);
  const allPinned = items.every((i) => i.pinned);
  const tpl: MenuItemConstructorOptions[] = [];
  if (one) {
    tpl.push({
      label: t('menu.copy'),
      click: () =>
        void copyItem(one.id).then((ok) =>
          send('ui:flash', {
            text: t(ok ? 'flash.copied' : 'flash.copy_failed'),
          }),
        ),
    });
    if (inNote) {
      // 자세히 보기는 메모를 떠나게 하므로 뺀다.
    } else if (one.type === 'text')
      tpl.push({
        label: one.note ? t('menu.open_in_notes') : t('menu.send_to_notes'),
        click: () => sendAction('openNote'),
      });
    else
      tpl.push({ label: t('menu.detail'), click: () => sendAction('detail') });
    tpl.push({
      label: one.type === 'link' ? t('menu.open_browser') : t('menu.open_app'),
      click: () => openItem(one.id),
    });
    tpl.push({
      label: t('menu.show_in_folder'),
      click: () => {
        const p = store.absPath(one);
        if (p) shell.showItemInFolder(p);
      },
    });
    if (inNote) {
      Menu.buildFromTemplate(tpl).popup({ window: win });
      return;
    }
    tpl.push({ type: 'separator' });
  }
  tpl.push({
    label: allPinned ? t('common.unpin') : t('common.pin'),
    click: () => {
      for (const i of items) store.update(i.id, { pinned: !allPinned });
    },
  });
  tpl.push({ label: t('menu.tags'), click: () => sendAction('tags') });
  if (one && (one.type === 'image' || one.type === 'file'))
    tpl.push({ label: t('menu.rename'), click: () => sendAction('rename') });
  tpl.push({ type: 'separator' });
  tpl.push({
    label:
      items.length > 1
        ? t('menu.delete_n', { n: items.length })
        : t('common.delete'),
    click: () => sendAction('delete'),
  });
  Menu.buildFromTemplate(tpl).popup({ window: win });
}

// ---------- 문서 ----------
/** 문서를 열고 화면을 문서로 옮긴다. 창을 띄우는 것은 부르는 쪽이 정한다. */
function showDoc(file: string, item?: { title: string }): void {
  void docs?.open(file, item);
  send('docs:show', undefined);
}

function viewItem(id: string): void {
  const item = store.get(id);
  const p = store.absPath(item);
  if (item && p && isDoc(p)) showDoc(p, { title: item.title });
}

/** "서랍에 넣기". 화면에 띄울 안내 문구를 돌려준다. */
async function keepDoc(): Promise<string | null> {
  const file = docs?.current();
  if (!file) return null;
  try {
    const res = await store.addFile(file, { source: 'drop' });
    return t(res?.duplicate ? 'flash.already_saved' : 'flash.saved');
  } catch (err) {
    return t('toast.save_failed', { e: errMsg(err) });
  }
}

/** 편집기로 쓸 프로그램을 고른다. 쓸 수 없는 것을 골랐으면 안내 문구를 돌려준다. */
async function pickEditor(): Promise<string | null> {
  if (!win) return null;
  const r = await dialog.showOpenDialog(win, {
    title: t('settings.editor_pick_title'),
    // 프로그램이 어디 설치됐는지 몰라도 바로가기로 고를 수 있다.
    defaultPath: app.getPath('desktop'),
    properties: ['openFile'],
    filters: [
      { name: t('settings.editor_programs'), extensions: ['exe', 'lnk'] },
    ],
  });
  const picked = r.filePaths[0];
  if (r.canceled || !picked) return null;
  const editor = programFrom(picked);
  if (!editor) return t('settings.editor_bad');
  applySettings({ docs: { editor } });
  return null;
}

async function pickDoc(kind: 'openFile' | 'openDirectory'): Promise<void> {
  if (!win) return;
  const r = await dialog.showOpenDialog(win, {
    properties: [kind, 'multiSelections'],
    ...(kind === 'openFile'
      ? { filters: [{ name: 'Markdown', extensions: ['md', 'markdown'] }] }
      : {}),
  });
  if (!r.canceled) await docs?.add(r.filePaths);
}

function openItem(id: string): void {
  const item = store.get(id);
  if (!item) return;
  if (item.type === 'link' && item.url) void shell.openExternal(item.url);
  else {
    const p = store.absPath(item);
    if (p) void shell.openPath(p);
  }
}

// ---------- IPC (타입 계약: src/shared/types.d.ts 의 Seorap.Ipc) ----------
function handle<C extends Seorap.IpcChannel>(
  channel: C,
  fn: (
    ...args: Seorap.Ipc[C]['args']
  ) => Seorap.Ipc[C]['result'] | Promise<Seorap.Ipc[C]['result']>,
): void {
  ipcMain.handle(channel, (_e, ...args: unknown[]) =>
    fn(...(args as Seorap.Ipc[C]['args'])),
  );
}

handle('items:list', () => store.list().map(serialize));
handle('items:fullText', (id) => store.fullTextForEdit(id));
handle('items:addNote', async () =>
  wrap(await store.addNote(settings.data.notes.wysiwyg)),
);
handle('items:addText', async (text, opts) => {
  const res = await store.addText(text, {
    source: 'manual',
    note: opts?.note !== false,
  });
  if (res?.item.type === 'link' && !res.duplicate)
    void fetchLinkTitle(res.item);
  return wrap(res);
});
handle('items:addFiles', async (paths) => {
  const out: Seorap.AddOutcome[] = [];
  for (const p of paths) {
    try {
      const r = wrap(await store.addFile(p, { source: 'drop' }));
      if (r) out.push(r);
    } catch (err) {
      out.push({ error: errMsg(err), path: p });
    }
  }
  return out;
});
handle('items:addBuffers', async (blobs) => {
  const out: Seorap.AddOutcome[] = [];
  for (const b of blobs) {
    try {
      const r = wrap(
        await store.addBuffer(Buffer.from(b.data), b.name, {
          mime: b.mime,
          source: 'drop',
        }),
      );
      if (r) out.push(r);
    } catch (err) {
      out.push({ error: errMsg(err) });
    }
  }
  return out;
});
handle('items:addUrl', async (url) => {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 15000);
    const res = await net.fetch(url, {
      signal: ctrl.signal,
      headers: { 'user-agent': 'Mozilla/5.0 Seorap/1.0' },
    });
    clearTimeout(t);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const mime = res.headers.get('content-type') ?? '';
    if (mime.startsWith('text/html')) {
      const r = await store.addText(url, { source: 'drop' });
      if (r && !r.duplicate) void fetchLinkTitle(r.item);
      return wrap(r);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    let name = '';
    try {
      name = decodeURIComponent(path.basename(new URL(url).pathname));
    } catch {
      /* ignore */
    }
    return wrap(await store.addBuffer(buf, name, { mime, source: 'drop' }));
  } catch {
    const r = await store.addText(url, { source: 'drop' });
    if (r && !r.duplicate) void fetchLinkTitle(r.item);
    const out = wrap(r);
    if (out) out.note = t('main.saved_as_link');
    return out;
  }
});
handle('items:captureClipboard', async () =>
  wrap(await captureClipboard('paste')),
);
handle('items:update', (id, patch) => {
  const it = store.update(id, patch);
  return it ? serialize(it) : null;
});
handle('items:delete', (ids) => store.remove(ids));
handle('items:reorder', (ids) => store.reorder(ids));
handle('items:copy', (id) => copyItem(id));
handle('items:open', (id) => openItem(id));
handle('items:view', (id) => viewItem(id));
handle('items:showInFolder', (id) => {
  const p = store.absPath(store.get(id));
  if (p) shell.showItemInFolder(p);
});
handle('items:contextMenu', (ids, inNote) => showContextMenu(ids, inNote));

ipcMain.on('items:startDrag', (e, raw: unknown) => {
  const ids = Array.isArray(raw)
    ? (raw as unknown[]).filter((x): x is string => typeof x === 'string')
    : [];
  const items = ids
    .map((id) => store.get(id))
    .filter((i): i is Seorap.Item => i !== null);
  const files = items
    .map((i) => store.absPath(i))
    .filter((p): p is string => p !== null);
  const first = files[0];
  if (!first) return;
  let icon = nativeImage.createEmpty();
  const t = store.absThumb(items[0] ?? null);
  if (t && fs.existsSync(t))
    icon = nativeImage.createFromPath(t).resize({ width: 96 });
  if (icon.isEmpty() && fs.existsSync(ICON_PNG))
    icon = nativeImage.createFromPath(ICON_PNG).resize({ width: 64 });
  e.sender.startDrag(
    files.length === 1 ? { file: first, icon } : { file: first, files, icon },
  );
});

// 금고
handle('vault:status', () => vault.status());
handle('vault:setup', (pw) => {
  const r = vaultCall(() => vault.setup(pw));
  if (r.ok) {
    applyContentProtection();
    refreshTrayMenu();
  }
  return r;
});
handle('vault:unlock', (pw) => {
  const r = vaultCall(() => vault.unlock(pw));
  if (r.ok) {
    applyContentProtection();
    refreshTrayMenu();
  }
  return r;
});
handle('vault:lock', () => vault.lock('manual'));
handle('vault:touch', () => {
  if (vault.unlocked) resetAutoLock();
  return vault.status();
});
handle('vault:list', () => vaultCall(() => vault.list()));
handle('vault:secret', (id) => vaultCall(() => vault.getSecret(id) ?? ''));
handle('vault:add', (fields) => vaultCall(() => vault.add(fields)));
handle('vault:update', (id, patch) => vaultCall(() => vault.update(id, patch)));
handle('vault:remove', (id) => vaultCall(() => vault.remove(id)));
handle('vault:copy', async (id, field) => {
  try {
    const result = await copySecret(id, field);
    resetAutoLock();
    return { ok: true, result };
  } catch (err) {
    return { ok: false, error: errMsg(err) };
  }
});
handle('vault:changePassword', (oldPw, newPw) =>
  vaultCall(() => vault.changePassword(oldPw, newPw)),
);
handle('vault:generate', (len, symbols) => generatePassword(len, symbols));
handle('vault:strength', (pw) => checkStrength(pw));
handle('vault:export', async (pw) => {
  const r = vaultCall(() => vault.exportPlain(pw));
  if (!r.ok) return r;
  if (!win) return { ok: false, error: t('main.no_window') };
  const save = await dialog.showSaveDialog(win, {
    title: t('dialog.export_title'),
    defaultPath: path.join(
      app.getPath('documents'),
      'seorap-vault-export.json',
    ),
    filters: [{ name: 'JSON', extensions: ['json'] }],
  });
  if (save.canceled || !save.filePath)
    return { ok: false, error: t('main.canceled') };
  fs.writeFileSync(save.filePath, JSON.stringify(r.result, null, 2), 'utf8');
  return { ok: true, result: save.filePath };
});

// 캘린더 · 플래너
/** 고치고 나면 떠 있던 그 항목의 알림을 내리고, 바뀐 목록을 화면에 보낸다. */
function changePlan<T>(
  kind: Seorap.PlanKind,
  id: string | undefined,
  fn: () => T,
): T {
  const result = reminders.change(fn);
  if (id) reminders.dismiss([`${kind}:${id}`]);
  send('planner:changed', planner.get());
  return result;
}
handle('planner:get', () => planner.get());
handle('planner:saveEvent', (input) =>
  changePlan('event', input.id, () => planner.saveEvent(input)),
);
handle('planner:saveTask', (input) =>
  changePlan('task', input.id, () => planner.saveTask(input)),
);
handle('planner:remove', (kind, id) =>
  changePlan(kind, id, () => planner.remove(kind, id)),
);

// 문서
handle('docs:get', async () => (await docs?.state()) ?? null);
handle('docs:refresh', () => docs?.refresh());
handle('docs:open', async (file) => {
  if (isDoc(file)) await docs?.open(file);
});
handle('docs:add', async (paths) => (await docs?.add(paths)) ?? false);
handle('docs:remove', (target) => docs?.remove(target));
handle('docs:toggle', (dir) => docs?.toggle(dir));
handle('docs:pickFile', () => pickDoc('openFile'));
handle('docs:pickFolder', () => pickDoc('openDirectory'));
handle('docs:edit', async () => {
  const file = docs?.current();
  return file ? openInEditor(file, settings.data.docs.editor) : null;
});
handle('docs:pickEditor', () => pickEditor());
handle('docs:keep', () => keepDoc());
handle('docs:allowRemote', () => docs?.allowRemote());
handle('docs:link', async (href) => (await docs?.follow(href)) ?? null);

// 설정
handle('settings:get', () => ({
  settings: settings.get(),
  shortcutErrors,
  isPackaged: app.isPackaged,
  version: app.getVersion(),
  systemLocale: app.getLocale(),
}));
handle('settings:set', (patch) => applySettings(patch));
handle('settings:stats', () => store.stats());
handle('settings:openDataDir', async () => {
  await shell.openPath(store.dir);
});
handle('settings:runCleanup', (days) => runCleanup(true, days));
handle('settings:pickDataDir', async () => {
  if (!win) return { ok: false };
  const r = await dialog.showOpenDialog(win, {
    title: t('dialog.pick_dir_title'),
    properties: ['openDirectory', 'createDirectory'],
  });
  const picked = r.filePaths[0];
  if (r.canceled || !picked) return { ok: false };
  // 옮기는 동안 수집한 항목은 새 폴더의 목록에 들어가지 못한다.
  watcher.stop();
  try {
    vault.lock('move');
    await store.moveTo(picked);
    vault.setFile(path.join(store.dir, 'vault.json'));
    planner.setFile(path.join(store.dir, 'planner.json'));
    reminders.check();
    settings.set({ dataDir: store.dir });
    send('items:changed', { type: 'reload' });
    return { ok: true, dir: store.dir };
  } catch (err) {
    return { ok: false, error: errMsg(err) };
  } finally {
    if (settings.data.autoCollect) void watcher.start();
  }
});
handle('update:check', () => runUpdateCheck());
handle('update:status', () => updates?.get() ?? null);
handle('update:advance', () => advanceUpdate());
handle('window:hide', () => {
  win?.hide();
});
handle('shell:openExternal', async (url) => {
  if (/^https?:/i.test(url)) await shell.openExternal(url);
});

function debounce(fn: () => void, ms: number): () => void {
  let t: NodeJS.Timeout | null = null;
  return () => {
    if (t) clearTimeout(t);
    t = setTimeout(fn, ms);
  };
}
