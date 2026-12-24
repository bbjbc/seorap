// Electron 44+ 의 비동기 클립보드 API(clipboard.read/write, ClipboardItem)를 감싼다.

import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  ClipboardItem,
  clipboard,
  type NativeImage,
  nativeImage,
} from 'electron';

const IMAGE_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/bmp',
] as const;

export interface ClipboardContent {
  files: string[];
  image: NativeImage | null;
  imageBuffer: Buffer | null;
  imageType: string | null;
  text: string;
  types: string[];
}

/** getType 은 Blob 또는 북마크 객체를 돌려준다. Blob 만 취한다. */
async function blobOf(item: ClipboardItem, type: string): Promise<Blob | null> {
  const v: unknown = await item.getType(type);
  return v instanceof Blob ? v : null;
}

async function textOf(item: ClipboardItem, type: string): Promise<string> {
  const b = await blobOf(item, type);
  return b ? b.text() : '';
}

/** 현재 클립보드 내용을 한 번 읽어 정리한다. */
export async function readClipboard(): Promise<ClipboardContent> {
  const items = await clipboard.read();
  const out: ClipboardContent = {
    files: [],
    image: null,
    imageBuffer: null,
    imageType: null,
    text: '',
    types: [],
  };
  for (const it of items) {
    out.types.push(...it.types);
    if (it.types.includes('text/uri-list')) {
      const list = await textOf(it, 'text/uri-list');
      for (const line of list.split(/\r?\n/)) {
        const l = line.trim();
        if (!l || l.startsWith('#') || !l.startsWith('file:')) continue;
        try {
          out.files.push(fileURLToPath(l));
        } catch {
          /* 잘못된 URI 는 건너뛴다 */
        }
      }
    }
    if (!out.imageBuffer) {
      const t = IMAGE_TYPES.find((x) => it.types.includes(x));
      if (t) {
        const blob = await blobOf(it, t);
        if (blob) {
          out.imageBuffer = Buffer.from(await blob.arrayBuffer());
          out.imageType = t;
        }
      }
    }
    if (!out.text && it.types.includes('text/plain')) {
      out.text = await textOf(it, 'text/plain');
    }
  }
  if (out.imageBuffer) {
    const img = nativeImage.createFromBuffer(out.imageBuffer);
    if (!img.isEmpty()) out.image = img;
  }
  return out;
}

export async function writeText(text: string): Promise<void> {
  await clipboard.writeText(text);
}

export async function writeImage(img: NativeImage): Promise<void> {
  // Buffer 는 SharedArrayBuffer 기반일 수 있어 BlobPart 로 바로 못 넘긴다. 복사해서 넘긴다.
  const png = new Uint8Array(img.toPNG());
  await clipboard.write([
    new ClipboardItem({ 'image/png': new Blob([png], { type: 'image/png' }) }),
  ]);
}

/** file:// URI 목록을 쓰면 Windows 에서는 CF_HDROP 으로 올라가 탐색기에 붙일 수 있다. */
export async function writeFiles(paths: string[]): Promise<void> {
  const list = paths.map((p) => pathToFileURL(p).toString()).join('\r\n');
  await clipboard.write([new ClipboardItem({ 'text/uri-list': list })]);
}

export async function readText(): Promise<string> {
  try {
    return await clipboard.readText();
  } catch {
    return '';
  }
}

export function clear(): void {
  try {
    clipboard.clear();
  } catch {
    /* 다른 프로세스가 잠근 경우 */
  }
}

function shortHash(data: string | Buffer): string {
  return crypto.createHash('sha1').update(data).digest('hex').slice(0, 16);
}

/** 변경 감지용 시그니처. 이미지는 전체를 복사하지 않고 크기 + 앞뒤 일부만 해시한다. */
export async function signature(): Promise<string> {
  const items = await clipboard.read();
  for (const it of items) {
    if (it.types.includes('text/uri-list')) {
      const list = await textOf(it, 'text/uri-list');
      if (/^file:/m.test(list)) return `f:${list.length}:${shortHash(list)}`;
    }
    const t = IMAGE_TYPES.find((x) => it.types.includes(x));
    if (t) {
      const blob = await blobOf(it, t);
      if (blob) {
        const n = blob.size;
        const head = Buffer.from(
          await blob.slice(0, Math.min(n, 8192)).arrayBuffer(),
        );
        const tail = Buffer.from(
          await blob.slice(Math.max(0, n - 8192), n).arrayBuffer(),
        );
        return `i:${n}:${shortHash(Buffer.concat([head, tail]))}`;
      }
    }
    if (it.types.includes('text/plain')) {
      const text = await textOf(it, 'text/plain');
      if (text.trim()) return `t:${text.length}:${shortHash(text)}`;
    }
  }
  return '';
}

/** Windows 에는 클립보드 변경 이벤트가 없어 폴링으로 감지한다. */
export class ClipboardWatcher {
  private timer: NodeJS.Timeout | null = null;
  private lastSig: string | null = null;
  /** 앱이 쓸 때마다 오른다. 읽는 사이에 값이 바뀌었으면 그 결과는 버린다. */
  private writes = 0;
  private writing = 0;
  private busy = false;
  private runs = 0;

  constructor(
    private readonly onChange: () => void,
    private readonly intervalMs = 800,
  ) {}

  async start(): Promise<void> {
    if (this.timer) return;
    const run = ++this.runs;
    const sig = await signature().catch(() => '');
    // 읽는 사이에 껐거나 다시 켰으면 이쪽은 물러난다. 그러지 않으면 끈 뒤에도 수집이 계속된다.
    if (run !== this.runs) return;
    this.lastSig = sig;
    this.timer = setInterval(() => void this.tick(), this.intervalMs);
  }

  stop(): void {
    this.runs++;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  get running(): boolean {
    return this.timer !== null;
  }

  /**
   * 앱이 스스로 클립보드에 쓸 때 감싼다. 쓴 내용을 바로 기준점으로 삼으므로 수집되지 않고,
   * 그 뒤에 사용자가 다른 앱에서 복사한 것은 곧바로 수집된다.
   */
  async own<T>(write: () => Promise<T>): Promise<T> {
    this.writes++;
    this.writing++;
    try {
      return await write();
    } finally {
      // 읽지 못하면 null 로 두어 다음 tick 이 기준점을 다시 잡게 한다.
      this.lastSig = await signature().catch(() => null);
      this.writing--;
    }
  }

  private async tick(): Promise<void> {
    if (this.busy || this.writing) return;
    this.busy = true;
    const { writes } = this;
    try {
      const sig = await signature();
      if (writes !== this.writes) return;
      if (sig === this.lastSig) return;
      const wasNull = this.lastSig === null;
      this.lastSig = sig;
      if (wasNull || !sig) return;
      this.onChange();
    } catch {
      /* 클립보드가 다른 프로세스에 잠겨 있을 수 있다 */
    } finally {
      this.busy = false;
    }
  }
}
