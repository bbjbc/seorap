// "문서" 화면의 메인 쪽. 지금 보는 마크다운 파일과 그 폴더를 들고, 바뀌면 화면에 다시 보낸다. 원본은 읽기만 한다.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { app, net, shell } from 'electron';
import { isDoc, resolveDocImage, resolveFromDoc } from './doc-path';
import { t } from './i18n';

/** 문서 속 그림 주소. main.ts 가 앱이 준비되기 전에 등록한다. */
export const DOC_SCHEME = 'mdimg';
const MAX_BYTES = 5 * 1024 * 1024;
/** 문서가 아주 많은 폴더에서 목록만 그리다 늦어지지 않게 한다. */
const MAX_LISTED = 1000;
/** 탐색기에서 열 때마다 쌓이므로, 넘치면 가장 먼저 넣은 것부터 뺀다. */
const MAX_FILES = 50;

const collator = new Intl.Collator(undefined, { numeric: true });
const same = (a: string, b: string): boolean =>
  a.toLowerCase() === b.toLowerCase();
const inside = (file: string, dir: string): boolean =>
  same(path.dirname(file), dir);

type Saved = Pick<Seorap.Settings['docs'], 'files' | 'folders' | 'last'>;

interface Options {
  send: (state: Seorap.DocsState) => void;
  /** 왼쪽 목록. 사용자가 넣거나 뺄 때만 바뀌고, 문서를 골라도 순서는 그대로다. */
  saved: () => Saved;
  save: (patch: Partial<Saved>) => void;
}

export class Docs {
  private file: string | null = null;
  private title = '';
  /** 보드에서 연 문서. 이미 서랍에 있고, 왼쪽 목록에는 넣지 않는다. */
  private stored = false;
  private data: Buffer | null = null;
  private error: string | null = null;
  /** 내용이 바뀔 때만 오른다. 화면은 이것이 같으면 글을 다시 그리지 않는다. */
  private rev = 0;
  private remote = false;
  /** 문서를 열거나 닫을 때마다 오른다. 늦게 읽힌 옛 문서를 가려낸다. */
  private turn = 0;
  /** 화면이 첫 상태를 받아 갔는지. 그 전에 보내면 화면이 덜 준비된 상태를 첫 상태로 안다. */
  private ready = false;
  private readonly watchers = new Map<string, fs.FSWatcher>();
  /** 폴더 → 그 안의 문서 이름 */
  private readonly listings = new Map<string, string[]>();

  constructor(private readonly opts: Options) {}

  /** 화면이 처음 물을 때. 아직 연 것이 없으면 지난번에 보던 문서를 연다. */
  async state(): Promise<Seorap.DocsState> {
    const { last, folders } = this.opts.saved();
    // 끊긴 네트워크 폴더가 있어도 화면은 뜨게 한다. 늦게 읽힌 것은 scan 이 따로 보낸다.
    await Promise.race([
      Promise.all(folders.map((f) => this.scan(f.path))),
      new Promise((r) => setTimeout(r, 800)),
    ]);
    if (!this.file && last) await this.load(last);
    this.watch();
    this.ready = true;
    return this.snapshot();
  }

  async open(file: string, item?: { title: string }): Promise<void> {
    if (!item) this.list(file);
    // 읽는 사이에 다른 문서를 또 열었으면 그쪽이 보낸다. 여기서 보내면 새 제목에 옛 글이 붙는다.
    if (await this.load(file, item)) this.send();
  }

  /** 파일과 폴더를 목록에 넣고 첫 번째를 연다. 넣을 것이 없으면 false. */
  async add(raw: readonly string[]): Promise<boolean> {
    const paths = raw.map((p) => path.resolve(p)); // 끝에 붙은 \ 를 뗀다
    const docs: string[] = [];
    const dirs: string[] = [];
    for (const p of paths) {
      const stat = await fs.promises.stat(p).catch(() => null);
      if (stat?.isDirectory()) dirs.push(p);
      else if (stat && isDoc(p)) docs.push(p);
    }
    for (const d of [...dirs].reverse()) await this.addFolder(d);
    for (const f of [...docs].reverse()) this.list(f);
    const names = dirs[0] ? await listDocs(dirs[0]) : [];
    const name = names.find((f) => /^readme\./i.test(f)) ?? names[0];
    const first = docs[0] ?? (dirs[0] && name && path.join(dirs[0], name));
    if (first) await this.open(first);
    else if (dirs.length) {
      this.watch();
      this.send();
    }
    return docs.length + dirs.length > 0;
  }

  /** 목록에서만 뺀다. 원본은 건드리지 않는다. */
  remove(target: string): void {
    const { files, folders } = this.opts.saved();
    this.opts.save({
      files: files.filter((f) => !same(f, target)),
      folders: folders.filter((f) => !same(f.path, target)),
    });
    // 보고 있던 문서가 목록에서 사라졌으면 닫는다.
    if (this.file && !this.stored && !this.listed(this.file)) {
      this.turn++;
      this.file = null;
      this.data = null;
      this.error = null;
      this.rev++;
      this.opts.save({ last: null });
    }
    this.watch();
    this.send();
  }

  toggle(dir: string): void {
    this.opts.save({
      folders: this.opts
        .saved()
        .folders.map((f) =>
          same(f.path, dir) ? { ...f, closed: !f.closed } : f,
        ),
    });
    this.send();
  }

  /**
   * 폴더 감시가 놓친 것을 따라잡는다. 폴더가 지워졌다 다시 생기거나(브랜치 전환 등) 네트워크가 끊겼다
   * 돌아오면 감시는 조용히 죽어 있다.
   */
  async refresh(): Promise<void> {
    this.watch();
    await Promise.all([
      ...this.opts.saved().folders.map((f) => this.scan(f.path)),
      this.reread(),
    ]);
  }

  allowRemote(): void {
    this.remote = true;
    this.send();
  }

  current(): string | null {
    return this.file;
  }

  /** 문서 안의 링크를 눌렀을 때. 안내할 말이 있으면 돌려준다. */
  async follow(href: string): Promise<string | null> {
    if (/^(?:https?|mailto):/i.test(href)) {
      await shell.openExternal(href);
      return null;
    }
    const abs =
      this.file && !/^[a-z][a-z\d+.-]*:/i.test(href)
        ? resolveFromDoc(this.file, href)
        : null;
    if (!abs || !fs.existsSync(abs)) return t('docs.no_target');
    // 문서가 아닌 파일은 실행될 수 있으므로 열지 않고 어디 있는지만 보여 준다.
    if (isDoc(abs)) await this.open(abs);
    else shell.showItemInFolder(abs);
    return null;
  }

  /**
   * mdimg:// 요청. 바깥 그림도 여기서 받아 넘긴다. 본 창의 CSP 를 인터넷에 열지 않아도 되고,
   * 사용자가 "그림 불러오기"를 누르기 전에는 화면이 무엇을 청하든 나가지 않는다.
   */
  image = async (req: Request): Promise<Response> => {
    const none = new Response('not found', { status: 404 });
    const raw = new URL(req.url).searchParams.get('p') ?? '';
    if (/^https?:/i.test(raw)) {
      if (!this.remote) return none;
      const res = await net
        .fetch(raw, { credentials: 'omit' })
        .catch(() => null);
      const type = res?.headers.get('content-type') ?? '';
      return res?.ok && type.startsWith('image/')
        ? new Response(res.body, { headers: { 'content-type': type } })
        : none;
    }
    const abs = this.file && resolveDocImage(this.file, raw);
    if (!abs || !fs.existsSync(abs)) return none;
    return net.fetch(pathToFileURL(abs).toString());
  };

  /** 다 읽었을 때 아직 이 문서를 보는 중이면 true */
  private async load(file: string, item?: { title: string }): Promise<boolean> {
    // 그림 허용은 문서마다 따로 묻는다. 보던 문서를 다시 연 것이면 그대로 둔다.
    if (!this.file || !same(this.file, file)) this.remote = false;
    const turn = ++this.turn;
    this.file = file;
    this.title = item?.title || path.basename(file);
    this.stored = item !== undefined;
    this.watch();
    const { data, error } = await readDoc(file);
    if (turn !== this.turn) return false;
    this.data = data;
    this.error = error;
    this.rev++;
    if (!this.stored) this.opts.save({ last: file });
    return true;
  }

  private listed(file: string): boolean {
    const { files, folders } = this.opts.saved();
    return (
      files.some((f) => same(f, file)) ||
      folders.some((d) => inside(file, d.path))
    );
  }

  /** 목록에 없으면 맨 위에 넣는다. 넣어 둔 폴더 안의 문서면 그 폴더를 펼치기만 한다. */
  private list(file: string): void {
    const { files, folders } = this.opts.saved();
    const dir = folders.find((d) => inside(file, d.path));
    if (dir?.closed)
      this.opts.save({
        folders: folders.map((d) => (d === dir ? { ...d, closed: false } : d)),
      });
    if (!this.listed(file))
      this.opts.save({ files: [file, ...files].slice(0, MAX_FILES) });
  }

  private async addFolder(dir: string): Promise<void> {
    const { files, folders } = this.opts.saved();
    const known = folders.some((d) => same(d.path, dir));
    this.opts.save({
      folders: known
        ? folders.map((d) => (same(d.path, dir) ? { ...d, closed: false } : d))
        : [{ path: dir, closed: false }, ...folders],
      // 따로 넣어 둔 문서가 이 폴더 것이면 폴더 쪽에만 남긴다. 같은 문서가 두 군데 보이지 않게 한다.
      files: files.filter((f) => !inside(f, dir)),
    });
    const key = folders.find((d) => same(d.path, dir))?.path ?? dir;
    this.listings.set(key, await listDocs(dir));
    this.watch();
  }

  private send(): void {
    this.opts.send(this.snapshot());
  }

  private snapshot(): Seorap.DocsState {
    const { files, folders } = this.opts.saved();
    const parent = (p: string): string => path.basename(path.dirname(p));
    const name = (p: string): string => path.basename(p) || p;
    return {
      file: this.file,
      title: this.title,
      dir: this.file && !this.stored ? path.dirname(this.file) : '',
      files: files.map((f) => ({
        name: path.basename(f),
        path: f,
        hint: parent(f),
      })),
      folders: folders.map((d) => ({
        name: name(d.path),
        path: d.path,
        // docs 처럼 이름이 겹치는 폴더만 윗폴더로 구분한다.
        hint: folders.some((o) => o !== d && same(name(o.path), name(d.path)))
          ? parent(d.path)
          : '',
        closed: d.closed,
        files: (this.listings.get(d.path) ?? []).map((n) => ({
          name: n,
          path: path.join(d.path, n),
        })),
      })),
      rev: this.rev,
      data: this.data,
      error: this.error,
      remote: this.remote,
      canKeep: this.file !== null && !this.stored,
    };
  }

  /** 편집기는 새 파일을 만들어 바꿔치기하기도 해서, 파일이 아니라 폴더를 지켜본다. */
  private watch(): void {
    const dirs = new Set(this.opts.saved().folders.map((d) => d.path));
    if (this.file) dirs.add(path.dirname(this.file));
    for (const [dir, w] of this.watchers)
      if (!dirs.has(dir) || !fs.existsSync(dir)) {
        w.close();
        this.watchers.delete(dir);
      }
    for (const dir of dirs) {
      if (this.watchers.has(dir)) continue;
      let timer: NodeJS.Timeout | null = null;
      try {
        const w = fs.watch(dir, (_e, changed) => {
          if (changed && !isDoc(changed)) return;
          if (timer) clearTimeout(timer);
          timer = setTimeout(() => {
            void this.scan(dir);
            if (this.file && inside(this.file, dir)) void this.reread();
          }, 120);
        });
        this.watchers.set(dir, w);
        // 폴더가 지워지거나 드라이브가 빠지면 난다. 보던 글은 그대로 둔다.
        w.on('error', () => {
          w.close();
          this.watchers.delete(dir);
          void this.scan(dir);
        });
      } catch {
        // 지켜볼 수 없는 위치면 새로 고침만 안 된다.
      }
    }
  }

  /** 넣어 둔 폴더의 문서 목록을 다시 읽고, 달라졌으면 보낸다. */
  private async scan(dir: string): Promise<void> {
    if (!this.opts.saved().folders.some((d) => d.path === dir)) return;
    const names = await listDocs(dir);
    if (!names.length) this.watch(); // 비었으면 폴더가 사라진 것일 수 있다. 죽은 감시를 놓는다.
    if (names.join('|') === this.listings.get(dir)?.join('|')) return;
    this.listings.set(dir, names);
    if (this.ready) this.send();
  }

  private async reread(): Promise<void> {
    const { file } = this;
    if (!file) return;
    const { data } = await readDoc(file);
    // 저장하는 도중이거나 지워졌으면 마지막으로 읽은 글을 계속 보여 준다.
    if (this.file !== file || !data || this.data?.equals(data)) return;
    this.data = data;
    this.error = null;
    this.rev++;
    this.send();
  }
}

async function listDocs(dir: string): Promise<string[]> {
  const entries = await fs.promises
    .readdir(dir, { withFileTypes: true })
    .catch(() => []);
  return entries
    .filter((e) => !e.isDirectory() && isDoc(e.name))
    .map((e) => e.name)
    .sort((a, b) => collator.compare(a, b))
    .slice(0, MAX_LISTED);
}

async function readDoc(
  file: string,
): Promise<{ data: Buffer | null; error: string | null }> {
  try {
    const { size } = await fs.promises.stat(file);
    if (size > MAX_BYTES) return { data: null, error: t('docs.too_big') };
    const data = await fs.promises.readFile(file);
    return { data, error: null };
  } catch {
    return { data: null, error: t('docs.unreadable') };
  }
}

/**
 * 설정에서 고른 편집기로 연다. Windows 기본 앱으로 열면 서랍이 기본일 때 제자리로 돌아온다.
 * 열지 못했으면 안내 문구를 돌려준다.
 */
export async function openInEditor(
  file: string,
  editor: string,
): Promise<string | null> {
  const exe =
    editor === 'vscode'
      ? ((await findVSCode()) ?? 'notepad.exe')
      : editor === 'notepad'
        ? 'notepad.exe'
        : editor;
  // 지워진 프로그램을 다른 것으로 몰래 바꾸지 않는다. 왜 다른 것이 열렸는지 알 수 없다.
  if (path.isAbsolute(exe) && !fs.existsSync(exe)) return t('docs.no_editor');
  return new Promise((resolve) => {
    const child = spawn(exe, [file], { detached: true, stdio: 'ignore' });
    child.once('error', (err) => {
      console.error('editor failed', err);
      resolve(t('docs.no_editor'));
    });
    child.once('spawn', () => {
      child.unref();
      resolve(null);
    });
  });
}

async function findVSCode(): Promise<string | null> {
  const exe = await app
    .getApplicationInfoForProtocol('vscode://')
    .then((i) => i.path)
    .catch(() => '');
  return /\.exe$/i.test(exe) && fs.existsSync(exe) ? exe : null;
}

/** 고른 것이 바로가기면 가리키는 프로그램으로 바꾼다. 실행 파일이 아니면 null. */
export function programFrom(picked: string): string | null {
  let exe = picked;
  if (/\.lnk$/i.test(picked))
    try {
      exe = shell.readShortcutLink(picked).target;
    } catch {
      return null;
    }
  return /\.exe$/i.test(exe) && fs.existsSync(exe) ? exe : null;
}
