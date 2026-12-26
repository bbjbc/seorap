// 마크다운 화면의 첫 상태. 앱을 다시 켠 것과 같은 상황이라 기능 테스트로는 보기 어렵다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Docs } from '../../../src/main/docs';

vi.mock('electron', () => ({ app: {}, net: {}, shell: {} }));

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seorap-docs-'));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('Docs.state', () => {
  it('reopens the last document and sends nothing before that', async () => {
    const file = path.join(dir, 'b.md');
    fs.writeFileSync(path.join(dir, 'a.md'), '# a');
    fs.writeFileSync(file, '# b');
    const send = vi.fn();
    const saved = {
      files: [],
      folders: [{ path: dir, closed: false }],
      last: file as string | null,
    };
    const docs = new Docs({
      send,
      saved: () => saved,
      save: (patch) => Object.assign(saved, patch),
    });
    const state = await docs.state();
    expect(send).not.toHaveBeenCalled();
    expect(state.file).toBe(file);
    expect(state.data?.toString()).toBe('# b');
    expect(state.folders[0]?.files.map((f) => f.name)).toEqual([
      'a.md',
      'b.md',
    ]);
    docs.remove(dir); // 폴더 감시를 놓는다
  });
});
