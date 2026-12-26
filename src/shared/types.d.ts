// 메인 · preload · 렌더러가 공유하는 계약.
// 전역 ambient 선언이라 import 없이 어디서든 Seorap.* 로 쓴다.

declare namespace Seorap {
  // ---------- 유틸 ----------
  type DeepPartial<T> = {
    [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K];
  };

  // ---------- 항목 ----------
  type ItemType = 'image' | 'text' | 'link' | 'file';

  interface Item {
    id: string;
    type: ItemType;
    createdAt: number;
    updatedAt?: number;
    pinned: boolean;
    tags: string[];
    title: string;
    source: string;
    file?: string;
    thumb?: string;
    hash?: string;
    size?: number;
    width?: number;
    height?: number;
    ext?: string;
    text?: string;
    truncated?: boolean;
    url?: string;
    linkTitle?: string;
    note?: boolean;
    /** 메모 편집 방식. true 면 위지위그, false 면 순수 텍스트. 없으면 설정의 기본값을 따른다. */
    md?: boolean;
    /** 메모 리스트 '직접 정렬' 순서. 작을수록 위. 없는 항목은 맨 위에 최신순으로. */
    order?: number;
  }

  /** 렌더러로 보낼 때 붙는 파생 필드 */
  interface ClientItem extends Item {
    thumbUrl: string | null;
    fileUrl: string | null;
  }

  interface ItemPatch {
    pinned?: boolean;
    tags?: string[];
    title?: string;
    linkTitle?: string;
    note?: boolean;
    md?: boolean;
    text?: string;
  }

  interface AddResult {
    duplicate: boolean;
    item: ClientItem;
    note?: string;
  }

  interface AddFailure {
    error: string;
    path?: string;
  }

  type AddOutcome = AddResult | AddFailure;

  interface DroppedBlob {
    name: string;
    mime: string;
    data: ArrayBuffer;
  }

  type ItemsChangedEvent =
    | { type: 'add'; item: ClientItem }
    | { type: 'update'; item: ClientItem }
    | { type: 'remove'; ids: string[] }
    | { type: 'reload' };

  type UiActionName =
    | 'settings'
    | 'newNote'
    | 'openNote'
    | 'detail'
    | 'tags'
    | 'rename'
    | 'delete';

  interface UiAction {
    action: UiActionName;
    ids?: string[];
  }

  interface Flash {
    text: string;
  }

  // ---------- 설정 ----------
  type CardSize = 'small' | 'medium' | 'large';
  type ClickAction = 'copy' | 'detail';
  type Mode = 'board' | 'notes' | 'calendar' | 'planner' | 'vault' | 'docs';
  type ShortcutKey = 'toggle' | 'quickSave' | 'newNote';
  type NoteSort = 'recent' | 'manual';
  /** UI 언어. 'system' 은 OS 언어를 따른다 (한국어가 아니면 영어). */
  type Language = 'system' | 'ko' | 'en';

  interface Settings {
    language: Language;
    shortcuts: Record<ShortcutKey, string>;
    autoCollect: boolean;
    autoStart: boolean;
    toast: boolean;
    board: { cardSize: CardSize; clickAction: ClickAction };
    notes: {
      mono: boolean;
      fontSize: number;
      showClipboardText: boolean;
      sort: NoteSort;
      /** 새 메모를 위지위그로 열지. 메모마다 item.md 로 덮어쓸 수 있다. */
      wysiwyg: boolean;
      /** 긴 줄을 화면 끝에서 접을지. 끄면 가로 스크롤. */
      wrap: boolean;
      /** 왼쪽 메모 목록을 펼쳐 둘지. 끄면 편집기만 남는다. */
      sidebar: boolean;
    };
    vault: {
      autoLockMinutes: number;
      clipboardClearSeconds: number;
      contentProtection: boolean;
      lockOnHide: boolean;
      genLength: number;
      genSymbols: boolean;
    };
    /** 한국 공휴일과 기념일·절기 표시. null 은 아직 고르지 않은 상태로, 한국어 UI 에서만 보인다. */
    /** files, folders: 마크다운 화면의 왼쪽 목록. last: 마지막으로 본 문서 */
    docs: {
      sidebar: boolean;
      files: string[];
      folders: { path: string; closed: boolean }[];
      last: string | null;
      /** 'vscode'(없으면 메모장), 'notepad', 또는 직접 고른 프로그램의 경로 */
      editor: string;
    };
    calendar: { holidays: boolean | null; observances: boolean | null };
    cleanup: { enabled: boolean; days: number };
    /** 새 버전 자동 확인 (GitHub Releases 조회, 6시간마다). 끄면 설정에서 수동 확인만. */
    updates: { check: boolean; lastCheckedAt: number };
    /** 첫 실행 시각. 스타 요청 배너 타이밍에 쓴다. */
    installedAt: number | null;
    /** GitHub 스타 요청 배너 상태 */
    starNudge: { done: boolean; snoozeUntil: number };
    dataDir: string | null;
    windowBounds: {
      x: number;
      y: number;
      width: number;
      height: number;
    } | null;
    lastMode: Mode;
  }

  type SettingsPatch = DeepPartial<Settings>;

  interface SettingsBundle {
    settings: Settings;
    shortcutErrors: Partial<Record<ShortcutKey, string>>;
    isPackaged: boolean;
    version: string;
    /** OS 언어 (app.getLocale). language 가 'system' 일 때 렌더러가 참고한다. */
    systemLocale: string;
  }

  interface SettingsApplyResult {
    settings: Settings;
    shortcutErrors: Partial<Record<ShortcutKey, string>>;
  }

  interface Stats {
    count: number;
    bytes: number;
    thumbBytes: number;
    byType: Record<ItemType, number>;
    dir: string;
    pinned: number;
  }

  interface PickDirResult {
    ok: boolean;
    dir?: string;
    error?: string;
  }

  // ---------- 업데이트 ----------
  interface UpdateInfo {
    version: string;
    url: string;
    publishedAt: number;
  }

  /** idle: 새 버전이 있다. ready: 다 받았고 다시 시작하면 설치된다. */
  type UpdatePhase = 'idle' | 'downloading' | 'ready' | 'failed';
  interface UpdateState {
    info: UpdateInfo;
    /** 앱 안에서 받아 설치할 수 있는가. 아니면 받기 페이지를 연다 (포터블, 개발 모드). */
    inApp: boolean;
    phase: UpdatePhase;
    percent: number;
  }

  type UpdateCheckResult =
    | { status: 'update'; info: UpdateInfo }
    | { status: 'latest' }
    | { status: 'error'; error: string };

  // ---------- 캘린더 · 플래너 ----------
  // 날짜는 'YYYY-MM-DD', 시각은 'HH:MM' (이 PC 의 시계 기준). 계산은 src/shared/plan.ts.
  type PlanKind = 'event' | 'task';
  type PlanColor = 'blue' | 'pink' | 'green' | 'yellow';

  interface PlanEvent {
    id: string;
    title: string;
    start: string;
    /** 끝나는 날. 하루짜리면 start 와 같다. */
    end: string;
    allDay: boolean;
    /** 하루 종일이어도 값은 남겨 둔다. 체크를 풀면 원래 시각이 돌아온다. */
    startTime: string;
    endTime: string;
    /** 시작 몇 분 전에 알릴지. 하루 종일은 자정 기준이라 당일 오전 9시가 -540. null 이면 알리지 않는다. */
    alarm: number | null;
    color: PlanColor;
    /** 연결한 보드·메모 항목 id */
    link: string | null;
    createdAt: number;
    updatedAt: number;
  }

  interface PlanTask {
    id: string;
    title: string;
    /** null 이면 '날짜 미정' */
    day: string | null;
    done: boolean;
    /** 그날 알릴 시각 */
    alarm: string | null;
    link: string | null;
    createdAt: number;
    updatedAt: number;
  }

  /** id 가 없으면 새로 만든다. */
  type PlanEventInput = Omit<PlanEvent, 'id' | 'createdAt' | 'updatedAt'> & {
    id?: string;
  };
  /** id 가 있으면 넘긴 필드만 고친다. */
  type PlanTaskInput = Partial<Omit<PlanTask, 'createdAt' | 'updatedAt'>>;

  interface PlannerData {
    events: PlanEvent[];
    tasks: PlanTask[];
  }

  interface PlanRef {
    kind: PlanKind;
    /** 없으면 화면만 연다. */
    id?: string;
  }

  // ---------- 금고 ----------
  interface VaultStatus {
    exists: boolean;
    unlocked: boolean;
    count: number;
    waitMs: number;
  }

  interface VaultFields {
    name?: string;
    username?: string;
    password?: string;
    url?: string;
    notes?: string;
    pinned?: boolean;
  }

  /** 목록·상세에 내보내는 형태. 비밀번호는 절대 포함하지 않는다. */
  interface VaultEntryPublic {
    id: string;
    name: string;
    username: string;
    url: string;
    notes: string;
    hasPassword: boolean;
    pinned: boolean;
    createdAt: number;
    updatedAt: number;
  }

  type VaultResult<T> =
    | { ok: true; result: T }
    | { ok: false; error: string; waitMs?: number };

  interface Strength {
    ok: boolean;
    score: number;
    reason?: string;
  }

  interface VaultLocked {
    reason: string;
  }

  // ---------- IPC 계약 (채널 → 인자, 결과) ----------
  interface Ipc {
    'items:list': { args: []; result: ClientItem[] };
    'items:fullText': { args: [id: string]; result: string };
    'items:addNote': { args: []; result: AddResult | null };
    'items:addText': {
      args: [text: string, opts?: { note?: boolean }];
      result: AddResult | null;
    };
    'items:addFiles': { args: [paths: string[]]; result: AddOutcome[] };
    'items:addBuffers': { args: [blobs: DroppedBlob[]]; result: AddOutcome[] };
    'items:addUrl': { args: [url: string]; result: AddResult | null };
    'items:captureClipboard': { args: []; result: AddResult | null };
    'items:update': {
      args: [id: string, patch: ItemPatch];
      result: ClientItem | null;
    };
    'items:delete': { args: [ids: string[]]; result: number };
    'items:reorder': { args: [ids: string[]]; result: void };
    'items:copy': { args: [id: string]; result: boolean };
    'items:open': { args: [id: string]; result: void };
    'items:view': { args: [id: string]; result: void };
    'items:showInFolder': { args: [id: string]; result: void };
    'items:contextMenu': {
      args: [ids: string[], inNote?: boolean];
      result: void;
    };

    'docs:get': { args: []; result: DocsState | null };
    'docs:refresh': { args: []; result: void };
    'docs:open': { args: [file: string]; result: void };
    'docs:add': { args: [paths: string[]]; result: boolean };
    'docs:remove': { args: [target: string]; result: void };
    'docs:toggle': { args: [dir: string]; result: void };
    'docs:pickFile': { args: []; result: void };
    'docs:pickFolder': { args: []; result: void };
    'docs:edit': { args: []; result: string | null };
    'docs:pickEditor': { args: []; result: string | null };
    'docs:keep': { args: []; result: string | null };
    'docs:allowRemote': { args: []; result: void };
    'docs:link': { args: [href: string]; result: string | null };

    'vault:status': { args: []; result: VaultStatus };
    'vault:setup': {
      args: [password: string];
      result: VaultResult<VaultStatus>;
    };
    'vault:unlock': {
      args: [password: string];
      result: VaultResult<VaultStatus>;
    };
    'vault:lock': { args: []; result: VaultStatus };
    'vault:touch': { args: []; result: VaultStatus };
    'vault:list': { args: []; result: VaultResult<VaultEntryPublic[]> };
    'vault:secret': { args: [id: string]; result: VaultResult<string> };
    'vault:add': {
      args: [fields: VaultFields];
      result: VaultResult<VaultEntryPublic>;
    };
    'vault:update': {
      args: [id: string, patch: VaultFields];
      result: VaultResult<VaultEntryPublic | null>;
    };
    'vault:remove': { args: [id: string]; result: VaultResult<number> };
    'vault:copy': {
      args: [id: string, field: 'password' | 'username'];
      result: VaultResult<boolean>;
    };
    'vault:changePassword': {
      args: [oldPw: string, newPw: string];
      result: VaultResult<VaultStatus>;
    };
    'vault:generate': {
      args: [length: number, symbols: boolean];
      result: string;
    };
    'vault:strength': { args: [password: string]; result: Strength };
    'vault:export': { args: [password: string]; result: VaultResult<string> };

    'planner:get': { args: []; result: PlannerData };
    'planner:saveEvent': {
      args: [input: PlanEventInput];
      result: PlanEvent | null;
    };
    'planner:saveTask': {
      args: [input: PlanTaskInput];
      result: PlanTask | null;
    };
    'planner:remove': { args: [kind: PlanKind, id: string]; result: void };

    'settings:get': { args: []; result: SettingsBundle };
    'settings:set': {
      args: [patch: SettingsPatch];
      result: SettingsApplyResult;
    };
    'settings:stats': { args: []; result: Stats };
    'settings:openDataDir': { args: []; result: void };
    'settings:runCleanup': { args: [days?: number]; result: number };
    'settings:pickDataDir': { args: []; result: PickDirResult };

    'update:check': { args: []; result: UpdateCheckResult };
    'update:status': { args: []; result: UpdateState | null };
    'update:advance': { args: []; result: void };

    'window:hide': { args: []; result: void };
    'shell:openExternal': { args: [url: string]; result: void };
  }

  type IpcChannel = keyof Ipc;

  /** 메인 → 렌더러 단방향 이벤트 */
  interface Events {
    'docs:changed': DocsState;
    /** 문서 화면으로 옮긴다. */
    'docs:show': undefined;
    'items:changed': ItemsChangedEvent;
    'ui:action': UiAction;
    'ui:flash': Flash;
    'window:shown': undefined;
    /** 창을 숨기거나 금고를 잠그기 직전. 미뤄 둔 저장을 지금 해야 한다. */
    'app:flush': undefined;
    'settings:changed': Settings;
    'vault:locked': VaultLocked;
    'update:changed': UpdateState;
    'planner:changed': PlannerData;
    'planner:open': PlanRef;
  }

  type Unsubscribe = () => void;

  // ---------- preload 가 렌더러에 노출하는 API ----------
  interface VaultApi {
    status(): Promise<VaultStatus>;
    setup(password: string): Promise<VaultResult<VaultStatus>>;
    unlock(password: string): Promise<VaultResult<VaultStatus>>;
    lock(): Promise<VaultStatus>;
    touch(): Promise<VaultStatus>;
    list(): Promise<VaultResult<VaultEntryPublic[]>>;
    secret(id: string): Promise<VaultResult<string>>;
    add(fields: VaultFields): Promise<VaultResult<VaultEntryPublic>>;
    update(
      id: string,
      patch: VaultFields,
    ): Promise<VaultResult<VaultEntryPublic | null>>;
    remove(id: string): Promise<VaultResult<number>>;
    copy(
      id: string,
      field: 'password' | 'username',
    ): Promise<VaultResult<boolean>>;
    changePassword(
      oldPw: string,
      newPw: string,
    ): Promise<VaultResult<VaultStatus>>;
    generate(length: number, symbols: boolean): Promise<string>;
    strength(password: string): Promise<Strength>;
    export(password: string): Promise<VaultResult<string>>;
    onLocked(cb: (e: VaultLocked) => void): Unsubscribe;
  }

  /** 저장하면 바뀐 전체 목록이 onChanged 로 돌아온다. */
  interface PlannerApi {
    get(): Promise<PlannerData>;
    saveEvent(input: PlanEventInput): Promise<PlanEvent | null>;
    saveTask(input: PlanTaskInput): Promise<PlanTask | null>;
    remove(kind: PlanKind, id: string): Promise<void>;
    onChanged(cb: (d: PlannerData) => void): Unsubscribe;
    /** 알림 창에서 '열기'를 눌렀을 때 */
    onOpen(cb: (ref: PlanRef) => void): Unsubscribe;
  }

  interface DocsState {
    file: string | null;
    title: string;
    /** 문서가 있는 폴더. 보드에서 열었으면 빈 문자열 */
    dir: string;
    /** 하나씩 넣은 문서. hint 는 들어 있는 폴더 이름 */
    files: { name: string; path: string; hint: string }[];
    /** 통째로 넣은 폴더. hint 는 이름이 겹칠 때만 있는 윗폴더 이름 */
    folders: {
      name: string;
      path: string;
      hint: string;
      closed: boolean;
      files: { name: string; path: string }[];
    }[];
    /** 내용이 바뀔 때만 오른다. */
    rev: number;
    data: Uint8Array | null;
    error: string | null;
    /** 이 문서에서 바깥 그림을 불러오기로 했는지 */
    remote: boolean;
    canKeep: boolean;
  }

  /** 문서를 열면 결과는 onChanged 로 온다. */
  interface DocsApi {
    get(): Promise<DocsState | null>;
    /** 넣어 둔 폴더와 보던 문서를 다시 확인한다. */
    refresh(): Promise<void>;
    open(file: string): Promise<void>;
    /** 파일과 폴더를 목록에 넣고 첫 번째를 연다. 넣을 것이 없으면 false. */
    add(paths: string[]): Promise<boolean>;
    /** 파일이나 폴더를 목록에서만 뺀다. */
    remove(target: string): Promise<void>;
    /** 폴더를 접거나 펼친다. */
    toggle(dir: string): Promise<void>;
    pickFile(): Promise<void>;
    pickFolder(): Promise<void>;
    /** 편집기로 연다. 열지 못했으면 안내 문구를 돌려받는다. */
    edit(): Promise<string | null>;
    /** 편집기로 쓸 프로그램을 고른다. 고른 것은 설정에 저장된다. */
    pickEditor(): Promise<string | null>;
    /** 서랍에 넣고 안내 문구를 돌려받는다. */
    keep(): Promise<string | null>;
    allowRemote(): Promise<void>;
    /** 안내할 말이 있으면 돌려받는다. */
    link(href: string): Promise<string | null>;
    onChanged(cb: (s: DocsState) => void): Unsubscribe;
    onShow(cb: () => void): Unsubscribe;
  }

  interface Api {
    listItems(): Promise<ClientItem[]>;
    fullText(id: string): Promise<string>;
    addNote(): Promise<AddResult | null>;
    addText(text: string, opts?: { note?: boolean }): Promise<AddResult | null>;
    addFiles(paths: string[]): Promise<AddOutcome[]>;
    addBuffers(blobs: DroppedBlob[]): Promise<AddOutcome[]>;
    addUrl(url: string): Promise<AddResult | null>;
    captureClipboard(): Promise<AddResult | null>;
    updateItem(id: string, patch: ItemPatch): Promise<ClientItem | null>;
    deleteItems(ids: string[]): Promise<number>;
    reorderItems(ids: string[]): Promise<void>;
    copyItem(id: string): Promise<boolean>;
    openItem(id: string): Promise<void>;
    /** 마크다운 파일을 문서 화면에서 연다. */
    viewItem(id: string): Promise<void>;
    showInFolder(id: string): Promise<void>;
    /** inNote: 메모 본문 속 그림. 지우기처럼 메모를 깨뜨리는 항목은 뺀다. */
    contextMenu(ids: string[], inNote?: boolean): Promise<void>;
    startDrag(ids: string[]): void;
    getPathForFile(file: File): string;

    vault: VaultApi;
    planner: PlannerApi;
    docs: DocsApi;

    getSettings(): Promise<SettingsBundle>;
    setSettings(patch: SettingsPatch): Promise<SettingsApplyResult>;
    getStats(): Promise<Stats>;
    openDataDir(): Promise<void>;
    pickDataDir(): Promise<PickDirResult>;
    runCleanup(days?: number): Promise<number>;

    hideWindow(): Promise<void>;
    openExternal(url: string): Promise<void>;

    checkUpdate(): Promise<UpdateCheckResult>;
    updateStatus(): Promise<UpdateState | null>;
    /** 업데이트 버튼. 상태에 따라 받기 페이지 열기, 내려받기, 다시 시작해서 설치 중 하나를 한다. */
    advanceUpdate(): Promise<void>;
    onUpdateChanged(cb: (s: UpdateState) => void): Unsubscribe;

    onItemsChanged(cb: (e: ItemsChangedEvent) => void): Unsubscribe;
    onUiAction(cb: (e: UiAction) => void): Unsubscribe;
    onFlash(cb: (e: Flash) => void): Unsubscribe;
    onWindowShown(cb: () => void): Unsubscribe;
    onFlush(cb: () => void): Unsubscribe;
    onSettingsChanged(cb: (s: Settings) => void): Unsubscribe;
  }

  // ---------- 토스트 창 ----------
  interface ToastPayload {
    kind?: 'ok' | 'info' | 'warn';
    text: string;
    thumb?: string | null;
    duration?: number;
  }

  interface ToastApi {
    onShow(cb: (p: ToastPayload) => void): void;
    onHide(cb: () => void): void;
  }

  // ---------- 일정 알림 창 ----------
  type ReminderAction = 'snooze' | 'open' | 'ok';

  interface ReminderCard {
    key: string;
    head: string;
    missed: boolean;
    lines: { title: string; sub: string }[];
    buttons: { action: ReminderAction; label: string }[];
  }

  interface ReminderApi {
    onShow(cb: (cards: ReminderCard[]) => void): void;
    act(key: string, action: ReminderAction): void;
    resize(height: number): void;
  }

  // ---------- 개발용 훅 (scripts/*.ts 가 executeJavaScript 로 호출) ----------
  interface DebugHooks {
    setMode(mode: Mode): void;
    openNote(id: string): void;
    newNote(): Promise<void>;
    openDetail(id: string): void;
    openSettings(): Promise<void>;
    openSwitcher(): void;
    searchSwitcher(q: string): void;
    closeAllModals(): void;
    refreshVault(): Promise<void>;
    selectSecret(id: string): Promise<void>;
    vaultEntryIds(): string[];
    items(): ClientItem[];
    noteId(): string | null;
    typeIntoEditor(text: string): void;
    starNudgeVisible(): boolean;
    starNudgeState(): {
      visible: boolean;
      shownThisSession: boolean;
      mode: Mode;
      modal: string | null;
      items: number;
      installedAt: number | null;
      done: boolean | null;
      snoozeUntil: number | null;
    };
    evaluateStarNudge(): void;
    editorText(): string;
    setNoteMd(md: boolean): Promise<void>;
    findInNote(q: string): {
      open: boolean;
      count: number;
      index: number;
      selStart: number;
      selEnd: number;
    };
    closeFind(): void;
    noteListIds(): string[];
    moveNote(id: string, beforeId: string | null): Promise<void>;
    showUpdate(s: UpdateState): void;
    updateVisible(): boolean;
    /** 부팅 시퀀스(설정 로드 → loadAll → setMode(lastMode))가 끝났는지 */
    booted(): boolean;
    /** 테스트 간 UI 상태 초기화: 열린 모달을 모두 닫는다 */
    resetUi(): void;
  }
}

interface Window {
  scrap: Seorap.Api;
  toast: Seorap.ToastApi;
  reminder: Seorap.ReminderApi;
  __seorap: Seorap.DebugHooks;
}
