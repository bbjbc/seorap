// 항목 저장소. 실제 임시 폴더에 파일을 쓰고 읽는다.
// 이미지 경로만 Electron 의 nativeImage 가 필요해서 비워 둔다. 나머지는 전부 진짜 동작이다.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  // addBuffer 는 먼저 이미지인지 물어본다. 항상 아니라고 답해 파일 경로로 흐르게 한다.
  nativeImage: { createFromBuffer: () => ({ isEmpty: () => true }) },
}));

const { Store } = await import('../../../src/main/store');
const { setLanguage } = await import('../../../src/main/i18n');

let dir: string;
let store: InstanceType<typeof Store>;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seorap-store-'));
  store = new Store(dir);
  setLanguage('en', 'en-US');
});
afterEach(() => {
  store.flush();
  fs.rmSync(dir, { recursive: true, force: true });
});

const daysAgo = (n: number): number => Date.now() - n * 86400e3;

describe('addText', () => {
  it('writes the body to its own file and keeps it in the index', async () => {
    const r = await store.addText('hello\nworld');
    expect(r?.duplicate).toBe(false);
    const item = r?.item;
    expect(item?.type).toBe('text');
    expect(item?.text).toBe('hello\nworld');
    expect(fs.readFileSync(path.join(dir, item?.file ?? ''), 'utf8')).toBe(
      'hello\nworld',
    );
  });

  it('takes the first line as the title', async () => {
    const r = await store.addText('  Shopping list  \nmilk\neggs');
    expect(r?.item.title).toBe('Shopping list');
  });

  it('normalises Windows line endings, so a paste from Notepad matches a paste from elsewhere', async () => {
    const a = await store.addText('one\r\ntwo');
    const b = await store.addText('one\ntwo');
    expect(a?.item.text).toBe('one\ntwo');
    expect(b?.duplicate).toBe(true);
    expect(b?.item.id).toBe(a?.item.id);
  });

  it('recognises a bare url as a link and remembers the address', async () => {
    const r = await store.addText('https://example.com/a?b=c');
    expect(r?.item.type).toBe('link');
    expect(r?.item.url).toBe('https://example.com/a?b=c');
    expect(r?.item.title).toBe('');
  });

  it('keeps a url with words around it as plain text', async () => {
    const r = await store.addText('see https://example.com for details');
    expect(r?.item.type).toBe('text');
  });

  it('returns the original instead of storing the same text twice', async () => {
    const first = await store.addText('same');
    const again = await store.addText('same');
    expect(again?.duplicate).toBe(true);
    expect(again?.item.id).toBe(first?.item.id);
    expect(store.list()).toHaveLength(1);
  });

  it('ignores empty or whitespace-only text rather than making a blank item', async () => {
    expect(await store.addText('')).toBeNull();
    expect(await store.addText('   \n\t ')).toBeNull();
    expect(store.list()).toHaveLength(0);
  });

  it('marks a note as a note, but never a link', async () => {
    const memo = await store.addText('a memo', { note: true });
    const link = await store.addText('https://example.com', { note: true });
    expect(memo?.item.note).toBe(true);
    expect(link?.item.note).toBe(false);
  });

  it('puts the newest item first', async () => {
    const a = await store.addText('first');
    const b = await store.addText('second');
    expect(store.list().map((i) => i.id)).toEqual([b?.item.id, a?.item.id]);
  });
});

describe('long text', () => {
  const LIMIT = 50000;

  it('keeps only a slice in the index but the whole thing on disk', async () => {
    const long = 'x'.repeat(LIMIT + 100);
    const r = await store.addText(long);
    const item = r?.item;
    expect(item?.truncated).toBe(true);
    expect(item?.text).toHaveLength(LIMIT);
    expect(store.readFullText(item ?? null)).toHaveLength(LIMIT + 100);
  });

  it('reads short text straight from the index without touching disk', async () => {
    const r = await store.addText('short');
    expect(r?.item.truncated).toBe(false);
    expect(store.readFullText(r?.item ?? null)).toBe('short');
  });

  it('returns empty for a missing item instead of throwing', () => {
    expect(store.readFullText(null)).toBe('');
  });
});

describe('addNote', () => {
  it('creates an empty note that is ready to type into', async () => {
    const r = await store.addNote();
    expect(r.item.note).toBe(true);
    expect(r.item.text).toBe('');
    expect(fs.existsSync(path.join(dir, r.item.file ?? ''))).toBe(true);
  });

  it('makes a separate note every time, since empty text cannot be deduplicated', async () => {
    const a = await store.addNote();
    const b = await store.addNote();
    expect(a.item.id).not.toBe(b.item.id);
    expect(store.list()).toHaveLength(2);
  });

  it('saves notes as .md so the data folder opens in any markdown editor', async () => {
    const r = await store.addNote();
    expect(r.item.file?.endsWith('.md')).toBe(true);
  });

  it('remembers which editor the note was made for', async () => {
    expect((await store.addNote(true)).item.md).toBe(true);
    expect((await store.addNote(false)).item.md).toBe(false);
  });
});

describe('note file migration', () => {
  it('moves an old .txt note to .md and pins it to plain text', async () => {
    // 0.3.2 까지 쓰던 모양: 메모 본문이 items/<id>.txt 에 있고 md 플래그가 없다.
    const r = await store.addText('old note', { note: true });
    const id = r?.item.id ?? '';
    const legacy = path.posix.join('items', `${id}.txt`);
    fs.writeFileSync(path.join(dir, legacy), 'old note', 'utf8');
    const raw = {
      version: 1,
      items: [{ ...r?.item, file: legacy, md: undefined }],
    };
    store.flush();
    fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify(raw));

    const reopened = new Store(dir);
    const item = reopened.get(id);
    expect(item?.file).toBe(path.posix.join('items', `${id}.md`));
    expect(fs.existsSync(path.join(dir, item?.file ?? ''))).toBe(true);
    // 이미 있던 메모를 위지위그가 다시 해석하면 본문이 바뀔 수 있으므로 그대로 둔다.
    expect(item?.md).toBe(false);
  });

  it('keeps one file per note when the editor mode is toggled', async () => {
    const r = await store.addNote(true);
    const id = r.item.id;
    store.update(id, { text: '# 제목' });

    // 서식 편집을 껐다 켜도 파일은 그대로 items/<id>.md 하나다.
    for (const md of [false, true, false]) {
      const item = store.update(id, { md });
      expect(item?.md).toBe(md);
      expect(item?.file).toBe(path.posix.join('items', `${id}.md`));
    }
    const files = fs
      .readdirSync(path.join(dir, 'items'))
      .filter((f) => f.startsWith(id));
    expect(files).toEqual([`${id}.md`]);
    expect(fs.readFileSync(path.join(dir, 'items', `${id}.md`), 'utf8')).toBe(
      '# 제목',
    );
  });

  it('leaves clipboard text alone until it is opened as a note', async () => {
    const r = await store.addText('just a clipboard snippet');
    expect(r?.item.file?.endsWith('.txt')).toBe(true);

    const id = r?.item.id ?? '';
    const promoted = store.update(id, { note: true });
    expect(promoted?.file?.endsWith('.md')).toBe(true);
    expect(fs.existsSync(path.join(dir, promoted?.file ?? ''))).toBe(true);
    expect(fs.existsSync(path.join(dir, 'items', `${id}.txt`))).toBe(false);
  });
});

describe('update', () => {
  it('rewrites the file and the title when the body changes', async () => {
    const r = await store.addText('old title\nbody');
    const updated = store.update(r?.item.id ?? '', { text: 'new title\nbody' });
    expect(updated?.title).toBe('new title');
    expect(fs.readFileSync(path.join(dir, updated?.file ?? ''), 'utf8')).toBe(
      'new title\nbody',
    );
  });

  it('caps tags so a runaway list cannot bloat the index', async () => {
    const many = Array.from({ length: 80 }, (_, i) => `t${i}`);
    const r = await store.addText('x');
    const updated = store.update(r?.item.id ?? '', { tags: many });
    expect(updated?.tags).toHaveLength(50);
  });

  it('drops tag entries that are not strings, since they come from IPC', async () => {
    const r = await store.addText('y');
    const updated = store.update(r?.item.id ?? '', {
      tags: ['ok', 7, null] as unknown as string[],
    });
    expect(updated?.tags).toEqual(['ok']);
  });

  it('leaves an unknown id alone and reports it', () => {
    expect(store.update('missing', { pinned: true })).toBeNull();
  });

  it('does not write text onto an item that has no body', async () => {
    const r = await store.addNote();
    const before = store.get(r.item.id)?.type;
    store.update(r.item.id, { pinned: true });
    expect(store.get(r.item.id)?.pinned).toBe(true);
    expect(store.get(r.item.id)?.type).toBe(before);
  });
});

describe('reorder', () => {
  it('numbers the given ids in order and ignores ones it does not have', async () => {
    const a = await store.addText('a');
    const b = await store.addText('b');
    store.reorder([b?.item.id ?? '', 'ghost', a?.item.id ?? '']);
    expect(store.get(b?.item.id ?? '')?.order).toBe(0);
    expect(store.get(a?.item.id ?? '')?.order).toBe(2);
  });
});

describe('remove', () => {
  it('deletes the item and its file from disk', async () => {
    const r = await store.addText('bye');
    const file = path.join(dir, r?.item.file ?? '');
    expect(await store.remove([r?.item.id ?? ''])).toBe(1);
    expect(store.get(r?.item.id ?? '')).toBeNull();
    expect(fs.existsSync(file)).toBe(false);
  });

  it('counts only what it actually had', async () => {
    const r = await store.addText('one');
    expect(await store.remove([r?.item.id ?? '', 'ghost'])).toBe(1);
  });
});

describe('cleanup', () => {
  it('removes items older than the cutoff and keeps pinned ones', async () => {
    const old = await store.addText('old');
    const oldPinned = await store.addText('old pinned');
    const fresh = await store.addText('fresh');
    const oldItem = store.get(old?.item.id ?? '');
    const pinnedItem = store.get(oldPinned?.item.id ?? '');
    if (oldItem) oldItem.createdAt = daysAgo(40);
    if (pinnedItem) {
      pinnedItem.createdAt = daysAgo(40);
      pinnedItem.pinned = true;
    }

    expect(await store.cleanup(30)).toBe(1);
    expect(store.get(old?.item.id ?? '')).toBeNull();
    expect(store.get(oldPinned?.item.id ?? '')).not.toBeNull();
    expect(store.get(fresh?.item.id ?? '')).not.toBeNull();
  });

  it('never removes notes, however old they are', async () => {
    const note = await store.addNote();
    const item = store.get(note.item.id);
    if (item) {
      item.createdAt = daysAgo(400);
      item.text = 'a note I still want';
    }

    expect(await store.cleanup(30)).toBe(0);
    expect(store.get(note.item.id)).not.toBeNull();
  });

  it('does nothing when everything is recent', async () => {
    await store.addText('recent');
    expect(await store.cleanup(30)).toBe(0);
    expect(store.list()).toHaveLength(1);
  });

  it('treats the cutoff as strictly older, so an item at the edge survives', async () => {
    const r = await store.addText('edge');
    const item = store.get(r?.item.id ?? '');
    if (item) item.createdAt = daysAgo(29);
    expect(await store.cleanup(30)).toBe(0);
  });

  it('keeps an old image while a note still shows it', async () => {
    const img = await store.addBuffer(Buffer.from('fake png'), 'shot.png');
    const imgId = img?.item.id ?? '';
    const stale = store.get(imgId);
    if (stale) stale.createdAt = daysAgo(40);

    const note = await store.addNote();
    store.update(note.item.id, {
      text: `see this

![](scrap://items/${imgId}.png)`,
    });

    expect(await store.cleanup(30)).toBe(0);
    expect(store.get(imgId)).not.toBeNull();
  });

  it('lets the image go once the note no longer points at it', async () => {
    const img = await store.addBuffer(Buffer.from('fake png'), 'shot.png');
    const imgId = img?.item.id ?? '';
    const stale = store.get(imgId);
    if (stale) stale.createdAt = daysAgo(40);

    const note = await store.addNote();
    store.update(note.item.id, {
      text: `![](scrap://items/${imgId}.png)`,
    });
    // 본문에서 지우면 표시가 남지 않아야 한다. 그래야 영영 안 지워지는 일이 없다.
    store.update(note.item.id, { text: 'never mind' });

    expect(await store.cleanup(30)).toBe(1);
    expect(store.get(imgId)).toBeNull();
  });

  it('finds references in a note too long to keep whole in the index', async () => {
    const img = await store.addBuffer(Buffer.from('fake png'), 'shot.png');
    const imgId = img?.item.id ?? '';
    const stale = store.get(imgId);
    if (stale) stale.createdAt = daysAgo(40);

    const note = await store.addNote();
    // 인덱스에는 앞 5만자만 남는다. 링크는 그 뒤에 둬서 파일을 읽어야만 보이게 한다.
    store.update(note.item.id, {
      text: `${'x'.repeat(60000)}
![](scrap://items/${imgId}.png)`,
    });
    expect(store.get(note.item.id)?.truncated).toBe(true);

    expect(await store.cleanup(30)).toBe(0);
    expect(store.get(imgId)).not.toBeNull();
  });
});

describe('stats', () => {
  it('counts items per type and adds up their sizes', async () => {
    await store.addText('hello');
    await store.addText('https://example.com');
    const s = store.stats();
    expect(s.count).toBe(2);
    expect(s.byType.text).toBe(1);
    expect(s.byType.link).toBe(1);
    expect(s.byType.image).toBe(0);
    expect(s.bytes).toBe('hello'.length + 'https://example.com'.length);
  });

  it('reports the folder and how many are pinned', async () => {
    const r = await store.addText('x');
    store.update(r?.item.id ?? '', { pinned: true });
    const s = store.stats();
    expect(s.dir).toBe(dir);
    expect(s.pinned).toBe(1);
  });

  it('is all zeros on an empty store', () => {
    const s = store.stats();
    expect(s.count).toBe(0);
    expect(s.bytes).toBe(0);
    expect(s.pinned).toBe(0);
  });
});

describe('index file', () => {
  it('reloads what was saved, so a restart keeps everything', async () => {
    await store.addText('kept');
    store.flush();
    const reopened = new Store(dir);
    expect(reopened.list()).toHaveLength(1);
    expect(reopened.list()[0]?.text).toBe('kept');
  });

  it('starts empty rather than crashing when the index is corrupt', async () => {
    await store.addText('x');
    store.flush();
    fs.writeFileSync(path.join(dir, 'index.json'), '{ not json');
    expect(new Store(dir).list()).toHaveLength(0);
  });

  it('refuses to open when the index exists but cannot be read, instead of starting empty', () => {
    const locked = path.join(dir, 'locked');
    // 폴더를 그 이름으로 두면 읽기가 ENOENT 가 아닌 오류로 실패한다.
    fs.mkdirSync(path.join(locked, 'index.json'), { recursive: true });
    expect(() => new Store(locked)).toThrow();
  });

  it('drops entries that are missing an id or type instead of trusting the file', () => {
    fs.writeFileSync(
      path.join(dir, 'index.json'),
      JSON.stringify({
        version: 1,
        items: [
          { id: 'ok', type: 'text' },
          { id: 'no-type' },
          { type: 'text' },
        ],
      }),
    );
    const reopened = new Store(dir);
    expect(reopened.list().map((i) => i.id)).toEqual(['ok']);
  });
});

describe('duplicates', () => {
  it('keeps the board and the notes apart', async () => {
    const memo = await store.addText('same words', { note: true });
    const card = await store.addText('same words');
    expect(card?.duplicate).toBe(false);
    expect((await store.addText('same words'))?.item.id).toBe(card?.item.id);
    expect((await store.addText('same words', { note: true }))?.item.id).toBe(
      memo?.item.id,
    );
  });

  it('stores one item when two saves of the same text overlap', async () => {
    const [a, b] = await Promise.all([
      store.addText('twice'),
      store.addText('twice'),
    ]);
    expect(store.items).toHaveLength(1);
    expect(a?.item.id).toBe(b?.item.id);
    expect(fs.readdirSync(store.itemsDir)).toHaveLength(1);
  });

  it('announces the existing item, so a pending delete can be called off', async () => {
    const first = await store.addText('back again');
    const seen: string[] = [];
    store.onChange((e) => {
      if (e.type === 'add') seen.push(e.item.id);
    });
    await store.addText('back again');
    expect(seen).toEqual([first?.item.id]);
  });
});

describe('when the disk gets in the way', () => {
  it('retries the index until the file is free again', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const rename = vi.spyOn(fs, 'renameSync').mockImplementation(() => {
      throw new Error('EPERM');
    });
    try {
      store.update((await store.addText('kept'))?.item.id ?? '', {
        pinned: true,
      });
      vi.advanceTimersByTime(400);
      expect(fs.existsSync(store.indexPath)).toBe(false);
      rename.mockRestore();
      vi.advanceTimersByTime(2100);
      expect(new Store(dir).items[0]?.pinned).toBe(true);
    } finally {
      vi.useRealTimers();
      vi.restoreAllMocks();
    }
  });

  it('refuses to hand the editor a cut-off body when the file cannot be read', async () => {
    const long = 'x'.repeat(60_000);
    const item = (await store.addText(long, { note: true }))?.item;
    expect(store.fullTextForEdit(item?.id ?? '')).toBe(long);
    fs.unlinkSync(path.join(dir, item?.file ?? ''));
    expect(() => store.fullTextForEdit(item?.id ?? '')).toThrow();
  });

  it('finishes a move even if an old file is held open by another app', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const s = new Store(path.join(dir, 'from'));
    await s.addText('moved');
    vi.spyOn(fsp, 'rm').mockRejectedValue(new Error('EBUSY'));
    await s.moveTo(path.join(dir, 'to'));
    vi.restoreAllMocks();
    expect(s.dir).toBe(path.join(dir, 'to'));
    expect(new Store(s.dir).items).toHaveLength(1);
  });
});

describe('planner data', () => {
  it('survives cleanup when an event or to-do links to it', async () => {
    const linked = await store.addText('linked');
    const other = await store.addText('other');
    for (const it of store.items) it.createdAt = daysAgo(40);
    const id = linked?.item.id ?? '';
    expect(await store.cleanup(30, new Set([id]))).toBe(1);
    expect(store.get(id)).not.toBeNull();
    expect(store.get(other?.item.id ?? '')).toBeNull();
  });

  it('moves with the data folder', async () => {
    const from = path.join(dir, 'from');
    const to = path.join(dir, 'to');
    const s = new Store(from);
    fs.writeFileSync(path.join(from, 'planner.json'), '{}');
    await s.moveTo(to);
    expect(fs.existsSync(path.join(to, 'planner.json'))).toBe(true);
    expect(fs.existsSync(from)).toBe(false);
  });
});

describe('moveTo', () => {
  it('refuses to move into a folder inside the current one, which would copy into itself', async () => {
    await expect(store.moveTo(path.join(dir, 'inner'))).rejects.toThrow(
      /inside the current one/,
    );
  });

  it('refuses a folder that already holds something', async () => {
    const target = fs.mkdtempSync(path.join(os.tmpdir(), 'seorap-target-'));
    fs.writeFileSync(path.join(target, 'mine.txt'), 'x');
    await expect(store.moveTo(target)).rejects.toThrow(/empty folder/);
    fs.rmSync(target, { recursive: true, force: true });
  });

  it('says so in the language that is set', async () => {
    setLanguage('ko', 'ko-KR');
    await expect(store.moveTo(path.join(dir, 'inner'))).rejects.toThrow(
      /현재 폴더 안쪽/,
    );
  });

  it('leaves files that are not its own in the old folder', async () => {
    const from = path.join(dir, 'from');
    const s = new Store(from);
    await s.addText('mine');
    fs.writeFileSync(path.join(from, 'thesis.docx'), 'not ours');
    await s.moveTo(path.join(dir, 'to'));
    expect(fs.readdirSync(from)).toEqual(['thesis.docx']);
  });

  it('carries the items across and leaves the old folder behind', async () => {
    const r = await store.addText('travels');
    store.flush();
    const target = path.join(
      fs.mkdtempSync(path.join(os.tmpdir(), 'seorap-move-')),
      'data',
    );
    const oldDir = dir;
    // afterEach 가 새 폴더를 치우도록 먼저 알려 둔다. 옮기고 나면 store.dir 이 여기다.
    dir = target;
    await store.moveTo(target);
    expect(store.dir).toBe(path.resolve(target));
    expect(fs.existsSync(path.join(target, r?.item.file ?? ''))).toBe(true);
    expect(store.list()).toHaveLength(1);
    expect(fs.existsSync(oldDir)).toBe(false);
  });
});

describe('onChange', () => {
  it('tells listeners what happened, and stops after unsubscribing', async () => {
    const seen: string[] = [];
    const off = store.onChange((e) => seen.push(e.type));
    const r = await store.addText('watched');
    store.update(r?.item.id ?? '', { pinned: true });
    await store.remove([r?.item.id ?? '']);
    expect(seen).toEqual(['add', 'update', 'remove']);
    off();
    await store.addText('unwatched');
    expect(seen).toHaveLength(3);
  });
});
